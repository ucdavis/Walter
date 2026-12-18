CREATE TABLE dbo.SupplyChainPurchaseLine
(
    SourceRowId int NOT NULL PRIMARY KEY,
    PoDescription nvarchar(max) NULL,
    SupplierNumber nvarchar(100) NOT NULL,
    Supplier nvarchar(500) NOT NULL,
    ItemDescription nvarchar(max) NULL,
    Amount decimal(19,2) NOT NULL,
    CategoryCode nvarchar(100) NULL,
    CategoryName nvarchar(500) NULL
);
GO
CREATE INDEX IX_SupplyChainPurchaseLine_SupplierCategory
    ON dbo.SupplyChainPurchaseLine (SupplierNumber, CategoryCode, SourceRowId)
    INCLUDE (Amount, Supplier, CategoryName);
GO
GRANT SELECT ON dbo.SupplyChainPurchaseLine TO WalterAppRole;
