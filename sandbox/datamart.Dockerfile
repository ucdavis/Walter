FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src/datamart
RUN dotnet tool install --tool-path /tools microsoft.sqlpackage --version 170.2.70
COPY datamart .
RUN dotnet build walter.sqlproj -c Release -o /dacpac

FROM mcr.microsoft.com/dotnet/runtime:8.0 AS runtime
# Use the same sqlcmd and ODBC driver as the sandbox SQL Server.
FROM mcr.microsoft.com/mssql/server:2022-latest
ENV DOTNET_ROOT=/usr/share/dotnet HOME=/tmp
COPY --from=runtime /usr/share/dotnet /usr/share/dotnet
COPY --from=build /tools /tools
WORKDIR /sandbox
COPY --from=build /dacpac/*.dacpac ./
COPY sandbox/init-databases.sh sandbox/setup-access.sql sandbox/seed-datamart.sql .
ENTRYPOINT ["/bin/bash", "/sandbox/init-databases.sh"]
