# Third-party notices

Copyright (c) 2026 Scott McIntosh. The [MIT License](LICENSE) covers Workplan Studio’s original code and documentation. The third-party components listed below retain their respective licenses and notices.

## Database and platform

The optional SQL Server 2022 Express container is proprietary and downloaded directly from its vendor. The operator reviews and accepts its terms. The .NET runtime/SDK, Ubuntu container layers and Debian/Ubuntu Argon2 package carry their own notices. Keep distro copyright records when distributing images. Argon2 upstream offers CC0 or Apache-2.0; inspect the installed package copyright record for the exact combination.

## Browser assets

System fonts are requested from the operating system. No font files or vendor screenshots are shipped. The ribbon uses inline path drawings and CSS. The product-comparison register and previous screenshots were omitted. Only the synthetic screenshot in docs is included.

The standard Docker build downloads ExcelJS 4.4.0 from the npm registry, verifies the package archive against its pinned SHA-256 checksum, and extracts the browser bundle for inclusion in the app image. The source repository includes the [download script](tools/excel.py) and the [upstream MIT notice](notices/ExcelJS.txt).

The browser bundle contains additional dependencies and embedded notices. Preserve those comments. Before distributing a compiled image, complete the license and attribution inventory for the dependencies in the bundle.

## Locked NuGet dependencies

License declarations below come from the exact .nupkg metadata. Packages expressing file-based terms require separate review. Included upstream license and third-party notice files are in notices/nuget/.

| Package | Version | Upstream declaration |
| --- | --- | --- |
| Microsoft.Data.SqlClient | 6.1.8 | MIT |
| Azure.Core | 1.50.0 | MIT |
| Azure.Identity | 1.17.1 | MIT |
| Microsoft.Bcl.AsyncInterfaces | 8.0.0 | MIT |
| Microsoft.Data.SqlClient.SNI.runtime | 6.0.3 | LICENSE.txt |
| Microsoft.Identity.Client | 4.84.2 | MIT |
| Microsoft.Identity.Client.Broker | 4.84.2 | MIT |
| Microsoft.Identity.Client.Extensions.Msal | 4.78.0 | MIT |
| Microsoft.Identity.Client.NativeInterop | 0.20.6 | LICENSE |
| Microsoft.IdentityModel.Abstractions | 8.14.0 | MIT |
| Microsoft.IdentityModel.JsonWebTokens | 7.7.1 | MIT |
| Microsoft.IdentityModel.Logging | 7.7.1 | MIT |
| Microsoft.IdentityModel.Protocols | 7.7.1 | MIT |
| Microsoft.IdentityModel.Protocols.OpenIdConnect | 7.7.1 | MIT |
| Microsoft.IdentityModel.Tokens | 7.7.1 | MIT |
| Microsoft.SqlServer.Server | 1.0.0 | MIT |
| System.ClientModel | 1.8.0 | MIT |
| System.Configuration.ConfigurationManager | 9.0.21 | MIT |
| System.IdentityModel.Tokens.Jwt | 7.7.1 | MIT |
| System.Memory.Data | 8.0.1 | MIT |
| System.Security.Cryptography.Pkcs | 9.0.21 | MIT |
| System.Security.Cryptography.ProtectedData | 9.0.21 | MIT |

## Browser bundle component inventory

Names present in the upstream 4.4.0 browser source map (build tooling may appear here too):

- @fast-csv/format
- @fast-csv/parse
- asn1.js
- base64-js
- bn.js
- brorand
- browser-pack
- browserify
- browserify-aes
- browserify-cipher
- browserify-des
- browserify-rsa
- browserify-sign
- buffer
- buffer-xor
- cipher-base
- core-js
- core-util-is
- create-ecdh
- create-hash
- create-hmac
- crypto-browserify
- dayjs
- des.js
- diffie-hellman
- elliptic
- events
- evp_bytestokey
- fast-csv
- hash-base
- hash.js
- hmac-drbg
- ieee754
- inherits
- isarray
- jszip
- lodash.escaperegexp
- lodash.groupby
- lodash.isboolean
- lodash.isequal
- lodash.isfunction
- lodash.isnil
- lodash.isundefined
- lodash.uniq
- md5.js
- miller-rabin
- minimalistic-assert
- minimalistic-crypto-utils
- parse-asn1
- pbkdf2
- process
- process-nextick-args
- public-encrypt
- randombytes
- randomfill
- readable-stream
- regenerator-runtime
- ripemd160
- safe-buffer
- safer-buffer
- saxes
- sha.js
- stream-browserify
- string_decoder
- timers-browserify
- util
- util-deprecate
- uuid
- xmlchars
