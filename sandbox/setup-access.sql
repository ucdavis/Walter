IF DB_ID(N'AppDb') IS NULL CREATE DATABASE [AppDb];
GO
IF SUSER_ID(N'WalterSandbox') IS NULL
    CREATE LOGIN [WalterSandbox] WITH PASSWORD = 'SandboxAppOnly123!';
GO
USE [AppDb];
GO
IF USER_ID(N'WalterSandbox') IS NULL CREATE USER [WalterSandbox] FOR LOGIN [WalterSandbox];
IF IS_ROLEMEMBER(N'db_owner', N'WalterSandbox') = 0 ALTER ROLE [db_owner] ADD MEMBER [WalterSandbox];
GO
USE [WalterDatamart];
GO
IF USER_ID(N'WalterSandbox') IS NULL CREATE USER [WalterSandbox] FOR LOGIN [WalterSandbox];
IF IS_ROLEMEMBER(N'WalterAppRole', N'WalterSandbox') = 0 ALTER ROLE [WalterAppRole] ADD MEMBER [WalterSandbox];
