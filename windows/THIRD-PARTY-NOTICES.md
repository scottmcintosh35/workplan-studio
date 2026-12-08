# Third-party notices

Copyright (c) 2026 Scott McIntosh. The [MIT License](LICENSE) covers Workplan Studio's original code and documentation. The third-party components below keep their own licenses.

## Included in the release

| Component | Version | License | Location |
| --- | --- | --- | --- |
| ExcelJS browser bundle | 4.4.0 (bundle dated 2023-10-19) | MIT, Copyright (c) 2014-2019 Guyon Roche | `site/exceljs.min.js`, notice in `site/ExcelJS-LICENSE.txt` |

The ExcelJS bundle contains further dependencies with their own embedded notices. Keep those comments if you redistribute the file.

## Downloaded or installed separately

- **Microsoft SQL Server 2022 Express** is proprietary software from Microsoft. With `-InstallSqlExpress` the installer downloads it directly from Microsoft, and it is installed only when you pass `-AcceptSqlServerLicenseTerms` to confirm that you have read and accepted its license terms.
- **IIS, ASP.NET and the .NET Framework** are Windows components covered by your Windows license.
- **Optional .mpp reader:** MPXJ (LGPL-2.1) and a Java runtime are not included. If you install them (see `mpp-reader/README.md`), keep their license files with them. `mpp-reader/MeridianMpp.java` is part of Workplan Studio and is under the MIT License.

Fonts come from the operating system. No font files are shipped.
