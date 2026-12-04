FROM node:22-bookworm-slim AS node
FROM mcr.microsoft.com/dotnet/sdk:10.0.302 AS build
COPY --from=node /usr/local/ /usr/local/
WORKDIR /src/web
COPY web/global.json .
COPY web/client/package*.json client/
RUN cd client && npm ci --no-audit --no-fund
COPY web/client client
COPY web/server server
COPY web/server.core server.core
# Publishing the server invokes the referenced client project's production build.
RUN --mount=type=cache,id=walter-sandbox-nuget,target=/root/.nuget/packages,sharing=locked \
    VITE_DISABLE_ANALYTICS=true dotnet publish server/server.csproj -c Release -o /publish -p:ShouldRunNpmInstall=false \
    && test -s /publish/wwwroot/index.html

FROM mcr.microsoft.com/dotnet/aspnet:10.0
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o app -g app /app/.aspnet/DataProtection-Keys
WORKDIR /app/server
COPY --from=build /publish .
USER app
EXPOSE 8080
ENTRYPOINT ["dotnet", "server.dll"]
