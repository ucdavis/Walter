"""Replace the local walter-supply-chain-preview sandbox purchase lines from an Oracle export."""
import argparse
import codecs
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import subprocess
import uuid

from openpyxl import load_workbook

HEADERS = ("PO Description", "Supplier Number", "Supplier", "Item Description",
           "Purchase Order Line Amount", "Category Code", "Category Name")
ROOT = Path(__file__).resolve().parents[1]
COMPOSE = ["docker", "compose", "-f", str(ROOT / "compose.sandbox.yml"),
           "-p", "walter-supply-chain-preview", "exec", "-T", "sql"]


def write_rows(book, output):
    rows = book.active.iter_rows(values_only=True)
    if tuple(str(cell).strip() for cell in next(rows)) != HEADERS:
        raise ValueError("Expected the seven Oracle purchase order columns on the active sheet.")
    output.write(codecs.BOM_UTF16_LE)
    count, total = 0, Decimal(0)
    for number, cells in enumerate(rows, start=2):
        if all(cell is None for cell in cells):
            continue
        fields = ["" if cell is None else str(cell) for cell in cells]
        if not fields[1].strip() or not fields[2].strip():
            raise ValueError(f"Missing supplier on row {number}")
        amount = Decimal(fields[4]).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
        fields[4] = format(amount, "f")
        if any("\x1e" in value or "\x1f" in value for value in fields):
            raise ValueError(f"Reserved delimiter on row {number}")
        output.write(("\x1f".join([str(number), *fields]) + "\x1e").encode("utf-16-le"))
        count += 1
        total += amount
    if not count:
        raise ValueError("Workbook contains no purchase lines.")
    return count, total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    book = load_workbook(args.workbook, read_only=True, data_only=True)
    path = f"/tmp/walter-po-{uuid.uuid4().hex}.dat"
    try:
        with subprocess.Popen([*COMPOSE, "sh", "-c", 'umask 077; cat > "$1"', "sh", path],
                              stdin=subprocess.PIPE) as upload:
            with upload.stdin:
                count, total = write_rows(book, upload.stdin)
            if upload.wait():
                raise RuntimeError("Could not stage workbook in the supply chain sandbox.")
        # Roll back the replacement if bulk conversion or reconciliation fails.
        sql = f"""
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        TRUNCATE TABLE dbo.SupplyChainPurchaseLine;
        BULK INSERT dbo.SupplyChainPurchaseLine FROM '{path}'
        WITH (DATAFILETYPE='widechar', FIELDTERMINATOR='0x1F00', ROWTERMINATOR='0x1E00',
              KEEPNULLS, MAXERRORS=0);
        IF (SELECT COUNT_BIG(*) FROM dbo.SupplyChainPurchaseLine) <> {count}
           OR (SELECT SUM(Amount) FROM dbo.SupplyChainPurchaseLine) <> {total}
           THROW 50000, 'Workbook reconciliation failed', 1;
        COMMIT;
        """
        subprocess.run([*COMPOSE, "sh", "-c",
                        'SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" exec /opt/mssql-tools18/bin/sqlcmd '
                        '-S localhost -U sa -C -b -d WalterDatamart'], input=sql.encode(), check=True)
        print(f"Imported {count:,} lines totaling {total:,.2f}.")
    finally:
        book.close()
        subprocess.run([*COMPOSE, "rm", "-f", path], check=True)


if __name__ == "__main__":
    main()
