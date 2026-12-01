# Production delivery

The Mumbai EC2 host checks GitHub every three minutes. A push to main starts CI. The host stages the current head only after its push run, ARM64 smoke test and multi-platform image publication succeed. A manual CI run does not publish images. The host pulls the app, web and backup by ARM64 manifest digest from the revision-specific GHCR tags and checks the revision labels. No inbound deployment port or GitHub-held AWS credentials are required.

Production uses the existing Compose project, database, environment files and nginx routes. The timer serializes releases with the production cutover lock. An API canary with scheduling disabled and a separate web process must serve the expected JS bundle and the package catalogue. Traffic switches through the canary while the permanent containers restart. Before recording success, the deployer checks the API, web, backup and public HTTPS route. The previous image references and static assets remain available. If a check fails, the deployer restores and verifies the previous release. A durable journal allows the next run to finish a rollback interrupted by a reboot.

## Operations

- Follow a deployment with `sudo journalctl -fu nirvana-deploy.service`. See the active release with `sudo readlink -f /opt/nirvana-docker/current` and check the next poll with `systemctl list-timers nirvana-deploy.timer`.
- To check immediately, run `sudo systemctl start nirvana-deploy.service`. To pause future deployments, stop the timer. Allow an active service to finish.
- After a failed rollout, inspect the journal, correct the issue and push a fix, or rerun the original main push run in GitHub. The failed run attempt is suppressed. If rollback itself fails the timer continues recovery before attempting another release.
- Database changes must follow expand/contract releases and allow the previously deployed application to run against the new schema. For each migration after V100, review that property and put `-- nirvana:rollback-compatible` in the first five lines. CI and the deployer check the declaration. Rollback restores containers and routes, never reverses production data. Incompatible schema transitions require a planned database change.
- Public GitHub API and GHCR access, existing registry read credentials, the current production Compose layout and native MySQL are required. An unavailable registry or GitHub API delays publication. Keep adequate disk space for prior images and archived browser assets.

Install or update these host-owned files from a reviewed checkout on EC2:

```sh
sudo install -d -m 0755 /usr/local/lib/nirvana-deploy
sudo install -m 0644 deploy/ec2/{release,stage,status}.py /usr/local/lib/nirvana-deploy/
sudo install -m 0644 deploy/ec2/nirvana-deploy.{service,timer} /etc/systemd/system/
sudo install -m 0644 deploy/ec2/nirvana-deployment-status.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now nirvana-deployment-status.timer
sudo systemctl enable --now nirvana-deploy.timer
```

The host runs the installed deployer. Changes to the deployer itself take effect after reinstalling it. Its regression tests run with `python3 -m unittest discover -s deploy/ec2`.

The admin dashboard links to **Deployment status**. Its read-only snapshot refreshes about every 20 seconds from the verified release link and system journal. The API container mounts only the snapshot directory. Times in the dashboard are in India Standard Time.
