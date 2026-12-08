-- Run with sqlcmd against the sandbox after publishing the datamart DACPAC.
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;

IF DB_NAME() <> N'WalterDatamart'
    THROW 51000, 'Select the WalterDatamart sandbox database before seeding.', 1;

BEGIN TRANSACTION;

-- Two initializers may share a Compose volume. Serialize the existence checks,
-- particularly for the GL facts and PPM roles, which have no unique key.
DECLARE @lockResult int;
EXEC @lockResult = sys.sp_getapplock @Resource = N'Walter sandbox datamart seed',
    @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 60000;
IF @lockResult < 0
    THROW 51001, 'Could not acquire the sandbox datamart seed lock.', 1;

DECLARE @now datetime2(3) = SYSUTCDATETIME();
DECLARE @month date = DATEFROMPARTS(YEAR(@now), MONTH(@now), 1);
DECLARE @projectStart date = DATEADD(month, -12, @month);

-- Keep these identities and memberships in sync with web/server/Demo/DemoDataSet.cs.
DECLARE @people TABLE (IamId char(10), EmployeeId char(8), FirstName varchar(64),
    LastName varchar(64), FullName varchar(128), Email varchar(128), IsFaculty bit);
INSERT @people VALUES
    ('DEMO000001', 'DEMO0001', 'Ada', 'Example', 'Professor Ada Example', 'ada.example@example.invalid', 1),
    ('DEMO000002', 'DEMO0002', 'Pat', 'Demo', 'Pat Demo', 'pat.demo@example.invalid', 0),
    ('DEMO000003', 'DEMO0003', 'Robin', 'Fiction', 'Professor Robin Fiction', 'robin.fiction@example.invalid', 1),
    ('DEMO000101', 'DEMO0101', 'Taylor', 'Sample', 'Taylor Sample', 'taylor.sample@example.invalid', 0),
    ('DEMO000102', 'DEMO0102', 'Casey', 'Placeholder', 'Casey Placeholder', 'casey.placeholder@example.invalid', 0),
    ('DEMO000103', 'DEMO0103', 'Morgan', 'Makebelieve', 'Morgan Makebelieve', 'morgan.makebelieve@example.invalid', 0);

INSERT dbo.People (IamId, EmployeeId, FirstName, LastName, FullName, Email, IsEmployee, IsFaculty)
SELECT IamId, EmployeeId, FirstName, LastName, FullName, Email, 1, IsFaculty
FROM @people p
WHERE NOT EXISTS (SELECT 1 FROM dbo.People t WHERE t.IamId = p.IamId);

DECLARE @projects TABLE (Number varchar(15), Name varchar(128), PiEmployeeId char(8),
    ProjectType varchar(16), EndMonth int);
INSERT @projects VALUES
    ('SP0DEMO101', 'Sky Garden Demonstration Research', 'DEMO0001', 'Sponsored', 18),
    ('SP0DEMO102', 'Rainbow Soil Demonstration Study', 'DEMO0001', 'Sponsored', 2),
    ('SP0DEMO103', 'Moon Orchard Demonstration Research', 'DEMO0003', 'Sponsored', 12),
    ('FPDEMO0104', 'Imaginary Laboratory Start-up', 'DEMO0001', 'Internal', 24);

MERGE dbo.PpmProjects AS t
USING (
    SELECT p.Number, p.Name, p.ProjectType, DATEADD(month, p.EndMonth, @month) AS EndDate,
        pm.Email AS PmEmail, pm.FullName AS PmName
    FROM @projects p
    JOIN @people pm ON pm.EmployeeId = 'DEMO0002'
) AS p ON t.ProjectNumber = p.Number
WHEN MATCHED AND (t.ProjectStartDate <> @projectStart OR t.ProjectEndDate <> p.EndDate) THEN
    UPDATE SET ProjectStartDate = @projectStart, ProjectEndDate = p.EndDate,
        LastUpdateDateTime = @now, LastUpdateUserId = 'sandbox'
WHEN NOT MATCHED THEN INSERT (ProjectNumber, Name, ProjectStartDate, ProjectEndDate, ProjectStatus,
    ProjectStatusCode, ProjectOrganizationName, BusinessUnitName, LegalEntityName, LegalEntityCode,
    ProjectTypeName, ProjectCategory, SponsoredProject, LastUpdateDateTime, LastUpdateUserId,
    GlPostingEntityCode, GlPostingDepartmentCode, GlPostingProjectCode,
    PrimaryProjectManagerEmail, PrimaryProjectManagerName)
VALUES (p.Number, p.Name, @projectStart, p.EndDate,
    'ACTIVE', 'ACTIVE', 'Department of Imaginary Research', 'DEMO', 'Demo University', 'DEMO',
    p.ProjectType, p.ProjectType, IIF(p.ProjectType = 'Sponsored', 1, 0), @now, 'sandbox',
    'DEMO', 'DEMO-DEPT', p.Number, p.PmEmail, p.PmName);

-- Project search lists only projects with ACTIVE portfolio rows.
INSERT dbo.FacultyDeptPortfolio (ProjectNumber, ProjectName, ProjectType, ProjectStatus)
SELECT p.Number, p.Name, p.ProjectType, 'ACTIVE'
FROM @projects p
WHERE NOT EXISTS (SELECT 1 FROM dbo.FacultyDeptPortfolio t WHERE t.ProjectNumber = p.Number);

MERGE dbo.PpmPersonRoles AS t
USING (
    SELECT p.Number, person.EmployeeId, person.Email, person.FullName, r.RoleName
    FROM @projects p
    CROSS APPLY (VALUES (p.PiEmployeeId, 'Principal Investigator'), ('DEMO0002', 'Project Manager')) r(EmployeeId, RoleName)
    JOIN @people person ON person.EmployeeId = r.EmployeeId
) AS r ON t.ScopeType = 'PROJECT' AND t.ProjectNumber = r.Number
    AND t.EmployeeId = r.EmployeeId AND t.RoleName = r.RoleName
WHEN MATCHED AND t.Source = 'Sandbox' AND t.StartDate <> @projectStart THEN
    UPDATE SET StartDate = @projectStart
WHEN NOT MATCHED THEN INSERT (ScopeType, Source, ProjectNumber, EmployeeId, Email, Name, RoleName, StartDate)
    VALUES ('PROJECT', 'Sandbox', r.Number, r.EmployeeId, r.Email, r.FullName, r.RoleName, @projectStart);

INSERT dbo.CompositeBenefitRates (RateSet, JobCode, Title, CBR, VacationAccrual)
SELECT 'DEMO', j.Code, j.Title, j.Cbr, j.VacationRate
FROM (VALUES ('DEMO-JOB', 'Fictional Research Specialist', 0.3000, 0.0800),
             ('DEMO-TECH', 'Fictional Laboratory Technician', 0.2800, 0.0750)) j(Code, Title, Cbr, VacationRate)
WHERE NOT EXISTS (SELECT 1 FROM dbo.CompositeBenefitRates t WHERE t.RateSet = 'DEMO' AND t.JobCode = j.Code);

INSERT dbo.ExpenditureTypeByAccount (NaturalAccount, ExpenditureCategory)
SELECT a.Code, a.Category
FROM (VALUES ('DM6001', '01 - Salaries and Wages'), ('DM6002', '02 - Fringe Benefits'),
             ('DM6003', '03 - Supplies / Services / Other Expenses'), ('DM6004', '07 - Travel')) a(Code, Category)
WHERE NOT EXISTS (SELECT 1 FROM dbo.ExpenditureTypeByAccount t WHERE t.NaturalAccount = a.Code);

DECLARE @departments TABLE (Code varchar(10), Name nvarchar(100));
INSERT @departments VALUES ('DEMO-DEPT', N'Department of Imaginary Research'),
    ('DEMO-FIELD', N'Fictional Field Studies');

-- Three complete month-end snapshots let the vacation report calculate usage
-- history, a positive lost cost at cap, and approaching/below-cap comparisons.
DELETE FROM dbo.EmployeeAccrualBalances
WHERE EmployeeId IN ('DEMO0101', 'DEMO0102', 'DEMO0103') AND PositionNumber = EmployeeId;

INSERT dbo.EmployeeAccrualBalances (EmployeeId, AsOfDate, PositionNumber, EmployeeName,
    EmployeeEmail, EmployeeClassDescription, HourlyRateFTE, TypeLabel, PrevBal, HoursTaken,
    AccrualHours, CalculatedBal, AccrualLimit, AccrualPercentage, Level5Dept, Level5DeptDesc, LoadDate)
SELECT e.EmployeeId, EOMONTH(@month, e.MonthOffset), e.EmployeeId, p.FullName, p.Email, e.Classification, e.HourlyRate,
    'Vacation', e.Balance + e.Taken - e.Accrued, e.Taken, e.Accrued, e.Balance, 240,
    e.Balance * 100.0 / 240, dept.Code, dept.Name, @now
FROM (VALUES
    ('DEMO0101', 'DEMO-DEPT', 'PSS',           36, -3, 230, 2, 10),
    ('DEMO0101', 'DEMO-DEPT', 'PSS',           36, -2, 240, 0, 10),
    ('DEMO0101', 'DEMO-DEPT', 'PSS',           36, -1, 240, 0,  0),
    ('DEMO0102', 'DEMO-FIELD', 'FY Researcher', 50, -3, 192, 4, 10),
    ('DEMO0102', 'DEMO-FIELD', 'FY Researcher', 50, -2, 198, 4, 10),
    ('DEMO0102', 'DEMO-FIELD', 'FY Researcher', 50, -1, 204, 4, 10),
    ('DEMO0103', 'DEMO-DEPT', 'PSS',           30, -3,  88, 8, 10),
    ('DEMO0103', 'DEMO-DEPT', 'PSS',           30, -2,  90, 8, 10),
    ('DEMO0103', 'DEMO-DEPT', 'PSS',           30, -1,  92, 8, 10)
) e(EmployeeId, Dept, Classification, HourlyRate, MonthOffset, Balance, Taken, Accrued)
JOIN @people p ON p.EmployeeId = e.EmployeeId
JOIN @departments dept ON dept.Code = e.Dept;

INSERT dbo.ChartStringSegment (SegmentName, Code, Description, ParentLevel0Code, ParentLevel0Name, LoadedAt)
SELECT N'UCD Financial Department', Code, Name, N'DEMO-COLLEGE', N'College of Imaginary Sciences', @now
FROM @departments d
WHERE NOT EXISTS (SELECT 1 FROM dbo.ChartStringSegment t WHERE t.SegmentName = N'UCD Financial Department'
    AND t.Code = d.Code);

-- Fixed accounting closes make filter and subtotal comparisons repeatable.
-- GL uses credit-negative revenue and beginning net position, and debit-positive expenses.
INSERT dbo.GlSummaryBalances (PeriodName, Entity, EntityDesc, Fund, FundDesc, Dept, DeptDesc,
    Account, AccountDesc, Purpose, PurposeDesc, Program, ProgramDesc, Project, ProjectDesc,
    Activity, ActivityDesc, InterEnt, InterEntDesc, AssetAmt, LiabAmt, OwnersEquityAmt,
    RevenueAmt, ExpenseAmt, RevEightAmt, EndBalWEight, EndBal, LoadedAt)
SELECT s.PeriodName, 'DEMO', 'Demo University', 'DEMO-FUND', 'Fictional Research Fund', d.Code, d.Name,
    a.Account, a.Name, 'DEMO-PURPOSE', 'Demonstration Research', 'DEMO-PROGRAM', 'Imaginary Research Program',
    p.Number, p.Name, 'DEMO-ACTIVITY', 'Presentation Examples', '00', 'No interentity activity',
    0, 0, a.NetPosition, a.Revenue, a.Expense, 0,
    a.NetPosition + a.Revenue + a.Expense, a.NetPosition + a.Revenue + a.Expense, @now
FROM (VALUES
    ('Oct-26', 'DEMO-DEPT',  'SP0DEMO101', -10000, -75000, 24000),
    ('Nov-26', 'DEMO-DEPT',  'SP0DEMO101', -10000, -90000, 30000),
    ('Oct-26', 'DEMO-FIELD', 'SP0DEMO103',  -5000, -40000, 10000),
    ('Nov-26', 'DEMO-FIELD', 'SP0DEMO103',  -5000, -45000, 12000)
) s(PeriodName, Dept, Project, NetPosition, Revenue, Expense)
JOIN @departments d ON d.Code = s.Dept
JOIN @projects p ON p.Number = s.Project
CROSS APPLY (VALUES
    ('DM3001', 'Beginning net position', s.NetPosition, 0, 0),
    ('DM4001', 'Research revenue', 0, s.Revenue, 0),
    ('DM6003', 'Research supplies', 0, 0, s.Expense)
) a(Account, Name, NetPosition, Revenue, Expense)
WHERE NOT EXISTS (SELECT 1 FROM dbo.GlSummaryBalances t WHERE t.PeriodName = s.PeriodName
    AND t.Entity = 'DEMO' AND t.Dept = d.Code AND t.Account = a.Account AND t.Project = p.Number
    AND t.Fund = 'DEMO-FUND' AND t.Purpose = 'DEMO-PURPOSE' AND t.Program = 'DEMO-PROGRAM'
    AND t.Activity = 'DEMO-ACTIVITY' AND t.InterEnt = '00');

COMMIT TRANSACTION;
