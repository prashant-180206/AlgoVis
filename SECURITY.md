# Security Policy

## Supported Versions

AlgoVis is under active development. Security fixes are provided for the latest version on the `main` branch.

| Version | Supported |
| --- | --- |
| Latest `main` | Yes |
| Older versions | No |

## Reporting a Vulnerability

Please do not report security vulnerabilities through public GitHub issues.

Instead, report them privately using GitHub's [private vulnerability reporting](https://github.com/prashant-180206/AlgoVis/security/advisories/new), or email the maintainer at prashantsuthar.1802@gmail.com.

Please include:

- A description of the vulnerability and its potential impact.
- Steps to reproduce or a proof of concept.
- Affected versions or commit hashes, if known.
- Any suggested mitigation or fix.

We will acknowledge receipt as soon as possible, investigate the report, and keep you informed about the resolution. Please allow reasonable time for a fix before publicly disclosing the issue.

## Scope

AlgoVis runs user-authored algorithm source inside its own TypeScript interpreter. It must never execute untrusted code through host `eval` or dynamic JavaScript execution. Reports involving sandbox escapes, interpreter execution flaws, Tauri permission issues, or dependency vulnerabilities are especially welcome.
