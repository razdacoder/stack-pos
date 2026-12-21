# Control plane (Deferred)

The central vendor system and the per deployment agent. Deferred until the first pilot runs; until then, the install and update scripts plus the local license CLI cover deployments by hand. Back to [index](index.md).

### 38. Control plane: fleet registry · needs a decision · GA
The vendor's own API and dashboard: businesses, deployments, releases, admin accounts with 2FA, IP allowlist, admin audit log.
**Done when:** the vendor signs in with 2FA, registers a business and deployment, and every change appears in the admin audit log; none of it ships in a business bundle.
- [ ] Design it (spec): `/architect control plane: fleet registry`

### 39. Deployment agent · needs a decision · GA
A small agent in every deployment that enrolls with a one time token, sends a heartbeat of operational metadata only, and pulls signed desired state.
**Done when:** three test deployments show live heartbeats in the fleet view; a stopped agent shows offline within 10 minutes; no business data ever leaves a deployment; a deployment works fully with the control plane down.
- [ ] Design it (spec): `/architect deployment agent`

### 40. Remote updates & staged rollout · needs a decision · GA
Releases published from CI, target version per deployment, channels, pinning, staged rollout, yanking, update windows, offline bundles for on premises sites.
**Done when:** setting one deployment's target updates only it, inside its window; a broken release rolls back and shows `update_failed` with an alert; a yanked release is skipped.
- [ ] Design it (spec): `/architect remote updates & staged rollout`

### 41. License issuing from control plane · needs a decision · GA
Issue, renew, change and revoke licenses centrally; the agent delivers them to the deployment.
**Done when:** a renewal issued centrally reaches the deployment without a manual step; the signing key never leaves the control plane.
- [ ] Design it (spec): `/architect license issuing from control plane`

### 42. Fleet alerts & remote actions · needs a decision
Alerts (offline, failed update, failed or stale backup, disk, license expiry) and opt in queued actions (backup now, update now, restart, diagnostic bundle).
**Done when:** each alert condition fires once on one channel; a queued action runs on the next agent check in and is audited; diagnostic bundles carry no personal data.
- [ ] Design it (spec): `/architect fleet alerts & remote actions`
