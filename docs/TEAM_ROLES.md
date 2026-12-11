# Team roles and permissions

Switched on with `TEAM_ROLES=1` in `.env` / `.env.production`. With `TEAM_ROLES=0` (the default) teams keep the
old fixed roles: owner, admin, member and viewer.

## What a role controls

A role is a set of permissions. They cover what a team shares (the shared pipeline, comments, tasks) and the
paid or sensitive actions each person can run from their own account. Company profiles, documents and credits
stay per person.

| Group | Permissions |
|---|---|
| Team pipeline | see the pipeline, comments and tasks; share tenders; change stage and owner; remove tenders someone else shared; comment; manage tasks |
| AI work | summaries, fit scores, analysis and deep analysis, clarification questions, bid responses, proposal and pack downloads |
| Market intelligence | Buyer intelligence, Supplier intelligence, Planning leads, Funding, Growth Studio |
| Outreach | send outreach emails |
| Billing | buy credits and manage the plan |
| Exports & integrations | pipeline CSV export, calendar feed and webhooks |
| Team admin | invite and remove people, change people's roles and permissions, create and edit roles, see the activity log |

The full list, with the wording people see, is `PERMISSIONS` in `tender_app/team_perms.py`.

## Roles

- **Owner**: has every permission, always. One per team; cannot be given out, edited or deleted.
- **Admin**: every permission by default.
- **Member**: own work (AI, intelligence, billing, exports) plus see, share, update and comment on the team
  pipeline and manage tasks.
- **Viewer**: own work plus seeing the team pipeline.
- New teams also get **Bid Manager**, **Bid Writer** and **Finance** to start from. Admins can rename, hide or
  delete these and create their own roles ("Start from" copies an existing one).

Built-in roles can be edited but not deleted. A custom role can only be deleted once its people are moved to
another role (the screen asks where to move them).

## Per-person changes

On top of their role, a person can be allowed something extra or have something removed (Members > Permissions).
They then show a "Custom" badge. What a person can do is: role permissions + allowed − removed. Nobody can
give out a permission they don't have themselves, change their own role or permissions, or change the owner.

## Invites

Admins with "Invite and remove people" can invite by email. The invite lasts 7 days and can be resent or
cancelled. Someone without an account signs up with that email; on sign-in they see the invitation and accept
or decline it. A person can be in one team at a time.

## Activity log

Role, permission, member and invite changes are written to `team_audit_log` and shown on the Activity tab to
people with "See the activity log", with a filter by person.

## How it is enforced

- The server checks every request. Team routes check their permission directly; own-account routes (AI,
  intelligence, billing, exports) are matched by `PATH_RULES` in `team_perms.py` in a `before_app_request` hook.
  A refusal is HTTP 403 with `{"ok": false, "error": "<plain reason>", "permission": "<key>"}`.
- People who are not in a team are never limited.
- In the browser, buttons the person may not use are greyed with the reason as their tooltip, and a click shows
  the reason instead of starting (`web/team-roles.js`). Any 403 with a `permission` shows its reason as a toast.
- Each person's permissions are cached for 5 seconds per server process, and cleared on every team change.

## Switching on

1. Set `TEAM_ROLES=1` in `.env.production` and deploy.
2. On first use the tables are created and existing teams migrate one-to-one (owner → Owner, admin → Admin,
   member → Member, viewer → Viewer), so nobody gains or loses access.
3. Switching back to `0` returns to the fixed roles; the role tables are left in place and the old role column is
   kept in step, so it can be switched on again.

Not built yet: transferring ownership, shared company profiles and a shared credit pool.

Tests: `tests/test_team_roles.py` (rules, route coverage and the full API flow).
