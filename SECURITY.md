# Security

This app holds access to people's Azure DevOps organizations, so security reports matter a lot.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through [GitHub's vulnerability reporting](https://github.com/jwnelen/devops-doesnt-lgtm/security/advisories/new) (the *Security* tab → *Report a vulnerability*). You will get a reply within a week.

Examples of what counts: a way for a website or another machine to use the local server, a token reaching the browser or a log, or a write to Azure DevOps beyond the allowed review actions.

## Supported versions

Only the latest release gets fixes. `npx devops-doesnt-lgtm` always runs the latest release unless you pin a version.
