-- Cognos-sourced version of dbo.usp_GetPositionBudgetsLocal.
-- Returns the same result set from dbo.PositionBudgetsCognos (UCP-391 Funding Entry,
-- campus-wide) plus IS_FUTURE, which marks funding entries effective after the load date.
-- ComboCode is returned as ACCOUNT_CODE to keep the result set shape.
-- Exactly one selector: @ProjectIds (lines on those projects), @FinancialDepartments (all current
-- lines of anyone with a current line in those departments' subtrees) or @EmployeeIds (their current lines).
CREATE PROCEDURE dbo.usp_GetPositionBudgetsCognos
    @ProjectIds VARCHAR(MAX) = NULL,
    @FinancialDepartments VARCHAR(MAX) = NULL,
    @EmployeeIds VARCHAR(MAX) = NULL,
    @FiscalYear VARCHAR(4) = NULL,
    @ApplicationName NVARCHAR(128) = NULL,
    @ApplicationUser NVARCHAR(256) = NULL,
    @EmulatingUser NVARCHAR(256) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @StartTime DATETIME2 = SYSDATETIME();
    DECLARE @RowCount INT;
    DECLARE @Duration_MS INT;
    DECLARE @ErrorMsg NVARCHAR(MAX);
    DECLARE @ParametersJSON NVARCHAR(MAX);
    DECLARE @FiscalYearNum SMALLINT = NULL;
    DECLARE @ValidatedProjects TABLE (ProjectId VARCHAR(15));
    DECLARE @ProjectId VARCHAR(15);
    DECLARE @Mode VARCHAR(12);

    CREATE TABLE #DeptCodes (Code VARCHAR(20) NOT NULL PRIMARY KEY);
    CREATE TABLE #People (EmployeeId NVARCHAR(11) NOT NULL PRIMARY KEY);

    -- Sanitize ApplicationName / ApplicationUser for logging
    EXEC dbo.usp_SanitizeInputString @ApplicationName OUTPUT;
    EXEC dbo.usp_SanitizeInputString @ApplicationUser OUTPUT;

    BEGIN TRY
        -- Build parameters JSON first so input/validation failures are logged by the CATCH below
        SET @ParametersJSON = (
            SELECT
                @ProjectIds AS ProjectIds,
                @FinancialDepartments AS FinancialDepartments,
                @EmployeeIds AS EmployeeIds,
                @FiscalYear AS FiscalYear,
                COALESCE(@ApplicationName, APP_NAME()) AS ApplicationName
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        SET @ProjectIds = NULLIF(LTRIM(RTRIM(@ProjectIds)), '');
        SET @FinancialDepartments = NULLIF(LTRIM(RTRIM(@FinancialDepartments)), '');
        SET @EmployeeIds = NULLIF(LTRIM(RTRIM(@EmployeeIds)), '');

        IF (CASE WHEN @ProjectIds IS NULL THEN 0 ELSE 1 END
            + CASE WHEN @FinancialDepartments IS NULL THEN 0 ELSE 1 END
            + CASE WHEN @EmployeeIds IS NULL THEN 0 ELSE 1 END) <> 1
            RAISERROR('Exactly one of @ProjectIds, @FinancialDepartments or @EmployeeIds must be provided', 16, 1);

        SET @Mode = CASE
            WHEN @ProjectIds IS NOT NULL THEN 'Projects'
            WHEN @FinancialDepartments IS NOT NULL THEN 'Departments'
            ELSE 'Employees'
        END;

        IF @Mode = 'Projects'
        BEGIN
            -- Convert FiscalYear to SMALLINT to match the column type; only applied when supplied
            IF @FiscalYear IS NOT NULL AND LEN(LTRIM(RTRIM(@FiscalYear))) > 0
                SET @FiscalYearNum = CAST(@FiscalYear AS SMALLINT);

            -- Parse and validate ProjectIds (mirrors usp_ParseProjectIdFilter, but kept as a
            -- table for a static join -- no dynamic SQL is needed for the local query).
            -- DISTINCT so duplicate ids in @ProjectIds cannot multiply the joined budget rows.
            INSERT INTO @ValidatedProjects (ProjectId)
            SELECT DISTINCT TRIM(value)
            FROM STRING_SPLIT(@ProjectIds, ',')
            WHERE TRIM(value) <> '' AND LOWER(TRIM(value)) <> 'null';

            IF NOT EXISTS (SELECT 1 FROM @ValidatedProjects)
                RAISERROR('No valid project IDs provided', 16, 1);

            -- LOCAL cursor: auto-deallocated when the proc unwinds (incl. via THROW), so a
            -- mid-loop validation failure cannot leak it across calls.
            DECLARE ProjectCursor CURSOR LOCAL FOR
                SELECT ProjectId FROM @ValidatedProjects;
            OPEN ProjectCursor;
            FETCH NEXT FROM ProjectCursor INTO @ProjectId;
            WHILE @@FETCH_STATUS = 0
            BEGIN
                EXEC dbo.usp_ValidateAggieEnterpriseProject @ProjectId;
                FETCH NEXT FROM ProjectCursor INTO @ProjectId;
            END;
            CLOSE ProjectCursor;
            DEALLOCATE ProjectCursor;
        END
        ELSE IF @Mode = 'Departments'
        BEGIN
            -- Supplied codes plus every department below them, as in usp_GetGlBalanceSummary.
            INSERT INTO #DeptCodes (Code)
            SELECT CAST(TRIM(value) AS VARCHAR(20)) FROM STRING_SPLIT(@FinancialDepartments, ',') WHERE TRIM(value) <> ''
            UNION
            SELECT Code FROM dbo.ChartStringSegment
            WHERE SegmentName = N'UCD Financial Department'
              AND (ParentLevel0Code IN (SELECT TRIM(value) FROM STRING_SPLIT(@FinancialDepartments, ','))
                OR ParentLevel1Code IN (SELECT TRIM(value) FROM STRING_SPLIT(@FinancialDepartments, ','))
                OR ParentLevel2Code IN (SELECT TRIM(value) FROM STRING_SPLIT(@FinancialDepartments, ','))
                OR ParentLevel3Code IN (SELECT TRIM(value) FROM STRING_SPLIT(@FinancialDepartments, ','))
                OR ParentLevel4Code IN (SELECT TRIM(value) FROM STRING_SPLIT(@FinancialDepartments, ','))
                OR ParentLevel5Code IN (SELECT TRIM(value) FROM STRING_SPLIT(@FinancialDepartments, ',')));

            INSERT INTO #People (EmployeeId)
            SELECT DISTINCT pb.EmployeeId
            FROM dbo.PositionBudgetsCognos pb
            JOIN #DeptCodes dc ON dc.Code = pb.FinancialDept
            WHERE pb.IsFuture = 0;
        END
        ELSE
        BEGIN
            INSERT INTO #People (EmployeeId)
            SELECT DISTINCT CAST(TRIM(value) AS NVARCHAR(11))
            FROM STRING_SPLIT(@EmployeeIds, ',')
            WHERE TRIM(value) <> '';
        END;

        SELECT
            pb.FiscalYear AS FISCAL_YEAR,
            pb.PositionNumber AS POSITION_NUMBER,
            pb.ComboCode AS ACCOUNT_CODE,
            pb.DistributionPercent AS DISTRIBUTION_PERCENT,
            pb.FundingEndDate AS FUNDING_END_DATE,
            pb.FundingEffectiveDate AS FUNDING_EFFECTIVE_DATE,
            pb.UcPercentPay AS UC_PERCENT_PAY,
            pb.NaturalAccount AS NATURAL_ACCOUNT,
            pb.FinancialDept AS FINANCIAL_DEPT,
            pb.ProjectId AS PROJECT_ID,
            p.Description AS PROJECT_DESCRIPTION,
            pb.Task AS TASK,
            fp.ProjectType AS PROJECT_TYPE,
            pb.FundCode AS FUND_CODE,
            pb.ProgramCode AS PROGRAM_CODE,
            pb.Purpose AS PURPOSE,
            pb.Activity AS ACTIVITY,
            pb.Award AS AWARD,
            pb.JobEffectiveDate AS JOB_EFFECTIVE_DATE,
            pb.JobEffectiveSequence AS JOB_SEQUENCE,
            pb.EmployeeId AS EMPLOYEE_ID,
            -- 1.0-FTE monthly rate; the client computes actual salary as MONTHLY_RATE * FTE.
            pb.MonthlyRate AS MONTHLY_RATE,
            pb.ExpectedEndDate AS JOB_END_DATE,
            pb.Fte AS FTE,
            pb.Name AS NAME,
            pb.PositionDescription AS POSITION_DESCRIPTION,
            pb.JobCode AS JOB_CODE,
            pb.BusinessUnit AS BUSINESS_UNIT,
            cbr.VacationAccrual AS VACATION_ACCRUAL,
            cbr.CBR AS COMPOSITE_BENEFIT_RATE,
            pb.IsFuture AS IS_FUTURE,
            pb.EarnCode AS EARN_CODE,
            -- Share of the person's pay for this earn code (1 when not split,
            -- NULL when Unsplit); the client multiplies it into the line salary.
            pb.EarnCodeShare AS EARN_CODE_SHARE,
            pb.EarnCodeStatus AS EARN_CODE_STATUS,
            fs.Description AS FUND_DESCRIPTION,
            ds.Description AS FINANCIAL_DEPT_DESCRIPTION,
            acs.Description AS ACTIVITY_DESCRIPTION,
            -- Whether the line is charged inside the requested departments; always 1 outside department mode.
            CAST(CASE WHEN @Mode <> 'Departments' OR dc.Code IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS IN_SELECTION
        FROM dbo.PositionBudgetsCognos pb
        LEFT JOIN dbo.Projects p ON pb.ProjectId = p.Code
        LEFT JOIN dbo.ChartStringSegment fs
            ON fs.SegmentName = N'UCD Fund' AND fs.Code = pb.FundCode
        LEFT JOIN dbo.ChartStringSegment ds
            ON ds.SegmentName = N'UCD Financial Department' AND ds.Code = pb.FinancialDept
        LEFT JOIN dbo.ChartStringSegment acs
            ON acs.SegmentName = N'UCD Activity' AND acs.Code = pb.Activity
        LEFT JOIN #DeptCodes dc ON dc.Code = pb.FinancialDept
        -- Rate set is the row's business unit; NULL (loaded before the column was mapped) is campus.
        LEFT JOIN dbo.CompositeBenefitRates cbr
            ON cbr.RateSet = COALESCE(pb.BusinessUnit, 'DVCMP') AND cbr.JobCode = pb.JobCode
        -- ProjectType is a project-level attribute; collapse the per-task/fund portfolio rows
        -- to one row per project so the join cannot multiply funding distributions.
        LEFT JOIN (
            SELECT ProjectNumber, MAX(ProjectType) AS ProjectType
            FROM dbo.FacultyDeptPortfolio
            WHERE ProjectNumber IN (SELECT ProjectId FROM @ValidatedProjects)
            GROUP BY ProjectNumber
        ) fp ON pb.ProjectId = fp.ProjectNumber
        WHERE (@Mode = 'Projects'
                AND pb.ProjectId IN (SELECT ProjectId FROM @ValidatedProjects)
                AND (@FiscalYearNum IS NULL OR pb.FiscalYear = @FiscalYearNum))
           OR (@Mode <> 'Projects'
                AND pb.IsFuture = 0
                AND pb.EmployeeId IN (SELECT EmployeeId FROM #People))
        ORDER BY pb.PositionNumber, pb.EarnCode
        OPTION (RECOMPILE);

        SET @RowCount = @@ROWCOUNT;
        SET @Duration_MS = DATEDIFF(MILLISECOND, @StartTime, SYSDATETIME());

        -- Log successful execution
        EXEC [dbo].[usp_LogProcedureExecution]
            @ProcedureName = 'dbo.usp_GetPositionBudgetsCognos',
            @Duration_MS = @Duration_MS,
            @RowCount = @RowCount,
            @Parameters = @ParametersJSON,
            @ApplicationName = @ApplicationName,
            @ApplicationUser = @ApplicationUser,
            @EmulatingUser = @EmulatingUser,
            @Success = 1;
    END TRY
    BEGIN CATCH
        SET @Duration_MS = DATEDIFF(MILLISECOND, @StartTime, SYSDATETIME());
        SET @ErrorMsg = ERROR_MESSAGE();

        -- Log failed execution
        EXEC [dbo].[usp_LogProcedureExecution]
            @ProcedureName = 'dbo.usp_GetPositionBudgetsCognos',
            @Duration_MS = @Duration_MS,
            @Parameters = @ParametersJSON,
            @ApplicationName = @ApplicationName,
            @ApplicationUser = @ApplicationUser,
            @EmulatingUser = @EmulatingUser,
            @Success = 0,
            @ErrorMessage = @ErrorMsg;

        -- Re-throw the error
        THROW;
    END CATCH
END;
GO
