FROM python:3.13-alpine AS assets
WORKDIR /src
COPY tools/excel.py tools/excel.py
RUN mkdir web && python tools/excel.py
FROM mcr.microsoft.com/dotnet/sdk:10.0-noble AS build
WORKDIR /src
COPY app/*.csproj app/packages.lock.json app/
RUN dotnet restore app --locked-mode
COPY app/ app/
COPY web/ web/
COPY schema/ schema/
COPY --from=assets /src/web/exceljs.min.js web/exceljs.min.js
RUN dotnet publish app --no-restore -c Release -o /out
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends libargon2-1 && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/ ./
COPY notices/ notices/
ENV ASPNETCORE_HTTP_PORTS=8080
USER app
ENTRYPOINT ["dotnet","Foundation.dll"]
