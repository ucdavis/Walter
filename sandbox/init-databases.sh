#!/usr/bin/env bash
set -euo pipefail

/tools/sqlpackage /Action:Publish /SourceFile:walter.dacpac \
    "/TargetConnectionString:Server=sql,1433;Database=WalterDatamart;User ID=sa;Password=${SQLCMDPASSWORD};Encrypt=True;TrustServerCertificate=True;"

sqlcmd=(/opt/mssql-tools18/bin/sqlcmd -S 'sql,1433' -U sa -b -C -I)
"${sqlcmd[@]}" -d master -i setup-access.sql
"${sqlcmd[@]}" -d WalterDatamart -i seed-datamart.sql
