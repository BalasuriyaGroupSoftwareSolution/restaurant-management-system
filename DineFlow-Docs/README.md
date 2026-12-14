# DineFlow documentation pack

Prepared 14 December 2026 for Balasuriya Group Software Solutions, from the DineFlow repository
(main branch, commit 9bf51ab) and the existing docs. Every document comes as Word (.docx, editable) and PDF.
Status of all documents: version 1.0, draft for review.

DineFlow is not IRD-approved software. The till prints receipts only; tax documents are issued by DineFlow Cloud,
and RAMIS stays a stub until IRD publishes its Web API.

## 01-before-build (planning and design)

| Code | Document | What it is for |
| --- | --- | --- |
| DF-SRS-01 | Software Requirements Specification | Functional requirements (with IDs, priority, status, test reference), non-functional requirements, interfaces, open questions |
| DF-SCOPE-02 | Project Scope and Plan | Goals, in and out of scope, stages and dates, milestones to launch, team, running costs, risks |
| DF-SAD-03 | Software Architecture and Design | Containers, components, design decisions, data model, key flows, security, deployment (includes all diagrams) |

These were written after the build, from the plan, stage guides and code, so they describe what was actually built.

## 02-after-build (testing, use, operations)

| Code | Document | What it is for |
| --- | --- | --- |
| DF-TST-04 | Test Plan and Results Summary | Test levels, inventory (about 680 automated tests), recorded results, known issues, manual checks to sign before go-live |
| DF-USR-05 | User Manual | Owners, managers, cashiers, kitchen, waiter/kiosk, Balasuriya Group Platform area, troubleshooting |
| DF-OPS-06 | Deployment and Operations Guide | Developer setup, release of till and cloud, hosting, configuration, daily checks, backups, incidents, launch checklist |
| DF-REL-07 | Release Notes | What was built by date, upgrade notes, known issues |
| DF-FEAT-08 | Feature List and Plan Matrix | All 59 feature keys with Starter / Professional / Enterprise mapping and readiness |
| DF-SETUP-09 | Setup and Go-Live Guide | Plain-language guide: team and PC setup, restaurant and till setup, SMS/WhatsApp/Xero/QuickBooks/card payment connections, going live, technology explained |

## 03-diagrams

`drawio/` editable diagrams (open in draw.io / diagrams.net), `png/` the same as pictures:

01 system context · 02 system architecture · 03 deployment · 04 till components · 05 API modules ·
06-09 cloud ER diagrams (core; customers and vouchers; operations; platform, people and finance) ·
10 till ER diagram · 11 use cases · 12 sequence: order to payment · 13 sequence: offline sync ·
14 sequence: tax invoice · 15 state machines

`from-repo/` the three diagrams already in `apps/api/docs/diagrams` (system overview, use case, POS ER), unchanged.

`_generator/` the Python scripts that drew the diagrams and wrote the Word files, for regenerating after changes.
