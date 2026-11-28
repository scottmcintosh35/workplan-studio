# Security

## Report a vulnerability

Contact the person who operates your Workplan Studio installation through your usual private support channel. Ask them to forward software security reports to Scott McIntosh, the repository maintainer.

If you have repository access but no private contact for the maintainer, [open an issue](https://github.com/scottmcintosh35/workplan-studio/issues/new) titled **Request for a private security contact** and mention @scottmcintosh35. Include only the contact request. Other repository collaborators can read issues, and issues may become public later. Share the details once you have a private channel.

In the private report, include the version or commit, the affected feature and account role, what you observed, what you expected, and the potential impact. Use fictional examples and redact passwords, session tokens, connection strings, and real project data.

## Deployment guidance

Use this preview on trusted internal networks. Complete first-admin enrollment on loopback before allowing other clients. Use HTTPS for remote access. Keep SQL and administrative secrets private.
