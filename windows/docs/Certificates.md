# HTTPS certificates

Workplan Studio only accepts HTTPS. Browsers trust the site when its certificate comes from an authority they already trust.

## Option 1: a certificate from your certificate authority (recommended)

If your organization has an internal certificate authority (for example Active Directory Certificate Services) or you use a public one, request a certificate for the site name, such as `planner.example.org`. Import it, with its private key, into **Local Computer > Personal** on the server (`certlm.msc`). Then install, or run the installer again, with its thumbprint:

```powershell
.\Install-WorkplanStudio.ps1 -HostName planner.example.org -CertificateThumbprint <thumbprint>
```

## Option 2: the self-signed certificate the installer creates

Without `-CertificateThumbprint`, the installer creates a 5-year self-signed certificate and exports its public part to `C:\Program Files\WorkplanStudio\workplan-studio-certificate.cer`. Each computer that opens the site must trust it:

- **Domain:** Group Policy Management > a policy linked to your computers > Computer Configuration > Policies > Windows Settings > Security Settings > Public Key Policies > **Trusted Root Certification Authorities** > Import the `.cer` file. Computers pick it up at the next policy refresh (`gpupdate /force`).
- **Single computer:** double-click the `.cer` file > Install Certificate > Local Machine > Place all certificates in: **Trusted Root Certification Authorities**.

## Renewing

The weekly *WorkplanStudio certificate check* task logs to the Application event log (source `WorkplanStudio`): event 3001 (Warning) when fewer than 60 days remain and 3002 (Error) once it has expired.

To renew, start a few weeks before the expiry date:

1. Get or create the new certificate. For a new self-signed one, in an elevated PowerShell on the server:

   ```powershell
   $cert = New-SelfSignedCertificate -DnsName planner.example.org -CertStoreLocation Cert:\LocalMachine\My `
     -NotAfter (Get-Date).AddYears(5) -KeyExportPolicy NonExportable -FriendlyName 'Workplan Studio'
   Export-Certificate -Cert $cert -FilePath C:\Temp\workplan-studio-certificate.cer
   ```

2. For a self-signed certificate, distribute the new `.cer` as above and wait until computers have it. Keep the old one distributed until step 4.
3. Switch the site: run `.\Install-WorkplanStudio.ps1 -CertificateThumbprint <new thumbprint>` with your usual options, or in IIS Manager open Sites > WorkplanStudio > Bindings > https and choose the new certificate.
4. After a week, remove the old certificate from Group Policy and from the server's certificate store.
