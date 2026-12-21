# Regression protection matrix

Each named workflow inherits its row's file, coverage, risk and status. All rows are static mappings with end-to-end verification pending. See 03 for actual suite results. Frontend uses unique source basenames under frontend/src (.tsx unless specified). Backend names expand to backend/src/routes/NAME.routes.ts with controller paths and individual verbs in 02. API paths below omit /api. A dash means no focused test identified. Numbers refer to related phase-prefixed Jest suites in backend/src/__tests__, including partial coverage only. DB indicates a deferred integration suite.

For each row repeat on main and candidate with identical synthetic fixtures. Compare role visibility, response codes, payloads, database deltas and external mock calls with flags off and again with isolated marketing enabled. Capture evidence separately for each action. Fail release on any unexpected difference.

Workflow | UI | Backend | Models | Endpoint family or action | Related tests | Risk and required comparison
---|---|---|---|---|---|---
Login, logout, token refresh, password change | App | auth | User | auth/login, logout, refresh, me, change-password under auth | 1, auth DB | Critical • compare invalidation, old token denial and redirect
Role checks and protected routes | App, roles.ts | middlewares/auth.ts, utils/access.ts | User, Dealer | auth/me, admin/users | 1,2 | Critical • replay every role and forbidden deep link
Admin dashboard and audit history | admin/Dashboard, AuditTrail | admin | User, Customer, TimelineEvent | admin/dashboard, admin/audit | 4 | High • compare totals and chronology
User and dealer management | UserManagement, DealerManagement | admin, dealer | User, Dealer | admin/users, admin/dealers, dealer/team | 4 | Critical • compare CRUD scope and reset rights
Hierarchy | TeamArchitecture | team-hierarchy | TeamHierarchy, User | team/hierarchy/tree, team/hierarchy/update | team-hierarchy, simple, integration (unauthenticated) | High • reject cycles and compare reporting paths
System settings and solar configuration | SystemSettings, AdminSolarConfig | system-setting, admin, solar-config | SystemSetting | system-settings, admin/config, admin/solar-config | 1 partial | Critical • preserve keys, price and subsidy outputs
Raw lead creation, bulk upload and duplicate checks | RawLeads | rawLead | RawLead, Lead, Customer | raw-leads, raw-leads/parse-excel, raw-leads/bulk | 4, campaigns DB | High • compare normalized phones and rejected rows
Call logs and conversion | RawLeads | rawLead | CallLog, RawLead, Lead | raw-leads/:id/call-log, raw-leads/:id/convert | campaigns DB related | High • preserve caller, history and single conversion
Campaigns and templates | Campaigns, CampaignDetail, Templates | campaign, template | Campaign, CampaignTemplate, RawLead | campaigns, campaigns/:id/status, templates | campaigns DB | Critical • draft only dispatch UI, 503 gates and unchanged counters
Lead management and follow-ups | LeadsBoard, LeadDetail | lead | Lead, CallLog, Notification | leads, leads/:id/call-log | 4,6 | High • compare transitions and reminder deduplication
Site visits | VisitMap, VisitDetail | visit | Visit, Lead | visits/calendar, visits/:id/complete | 2, geo related | High • verify time, assignment and check-in boundaries
Proposal creation, revision and sharing | SolarDesigner, ProposalViewer, useShareProposal | proposal, proposal-chatbot | SolarProposal, Lead | proposals, proposals/:id/revise, proposals/:id/generate-link, proposals/public/:token | 2,6 related | Critical • freeze versions, token scope and PDF amounts
Deal closing and invoice creation | CustomerBoard, InvoiceCenter | invoice | Customer, Invoice, SolarProposal | invoices/close-deal/preview, invoices/close-deal | 3,6 | Critical • compare preview, taxes and single close
Sizing and energy generation | SolarDesigner | solar-engine | SolarProposal, SystemSetting | solar-engine/size, solar-engine/calculate | solar-calculator | Critical • fixed roof, capacity, subsidy and annual yield
Studio, 2D drawing, 3D visualization and panel placement | StudioPage, DesignCanvas, Solar3DViewer, PanelLayoutEngine.ts | solar-project | SolarProject | solar-projects, solar-projects/:id | — | High • compare saved geometry, scale and panel count
Shadow analysis | shadow-engine.ts, StudioPage | solar-engine | SolarProject | solar-engine/shading-report | — | High • fixed date, location and shading result
SLD generation and wire sizing | SLDView, WireSizeCalculatorModal, WireSizeCalc.ts | solar-project for persistence | SolarProject | client calculations, solar-projects | — | Critical • compare circuit diagram and conductor selections
Documents and agreements | CustomerPage | document | Document, Customer | documents/upload, documents/:id/download | 4 storage related | Critical • signed access and unchanged checklist links
Scheme checklist, loan and net metering status | ChecklistDrawer | documentation | DocumentationChecklist, Customer | documentation/checklist/:customerId | 6 related | High • compare status transitions and completion prerequisites
Stock management and transaction history | StockInventory, StockHistory | warehouse | StockItem, StockTransaction | warehouse/stock, warehouse/transactions | 4 related | Critical • reconcile balances to ledger
BOM, stock deduction and material dispatch | Pipeline | bom, warehouse | BOMItem, Dispatch, StockItem, StockTransaction | bom/:customerId, warehouse/dispatch/:customerId | 4,6 related | Critical • compare quantities, retry and cancellation returns
Site survey | SiteSurveyForm | site-survey | SiteSurvey, Customer | site-surveys | — | High • compare ownership and saved measurements
Delivery confirmation and shortage reporting | InstallationMap, CustomerPage | installation | Dispatch, Customer | installation/dispatches/:dispatchId/confirm | 4 | High • compare receipt state and missing parts
Installation completion | InstallationComplete | installation | Customer, TimelineEvent | installation/:customerId/complete | 6 related | High • preserve required evidence and timeline
Payment recording, outstanding balance and milestones | PaymentHistory, Receivables | payment, finance | Payment, Invoice | payments, accounts/receivables, accounts/customer/:customerId/financial | 3,6 | Critical • compare partial payments, rounding and remaining dues
Customer completion and cancellation | CustomerPage | customer, installation, payment | Customer, Invoice, TimelineEvent | customers/:id, customers/:id/cancel | 4,6 | Critical • verify completion gates and no duplicate reversals
Attendance and holidays | AdminAttendance | attendance, holiday | AttendanceLog, DailyAttendance, Holiday | attendance/mark, attendance/matrix, holidays | geo related | High • compare workdays and geofence, isolate festivals
Travel logs, petrol claims and payroll | travel.ts, PetrolClaims, Payroll | travel-log, payroll | TravelLog, DailyAttendance, User | travel-logs/bulk-approve, payroll | 1,3 | Critical • compare mileage approvals and exact pay
Tasks and escalations | TasksPage, EscalationLog | task, escalation | Task, EscalationLog | tasks, escalations/check | 4, escalation-log DB | High • compare overdue timing and recipients
Performance and project oversight | TeamPerformance, KanbanBoard | performance, project-head | PerformanceSnapshot, TeamHierarchy | performance/me, project-head/kanban | — | High • compare supervisor visibility and metrics
Dealer isolation | DealerDashboard, DealerTeam | dealer, middlewares/auth.ts | Dealer, User, Customer | dealer/dashboard, dealer/team, customers | 2,6 | Critical • cross-tenant reads, writes and exports must match baseline
AI chatbot | ProposalChatbot | proposal-chatbot | ChatbotConversation, SolarProposal | proposals/chatbot/message | — | High • fake provider and compare token scope
AI voice configuration | AIVoiceComingSoon | ai-voice-campaign, index.ts | AIVoiceCampaign, AIVoiceCall | ai-voice-campaigns | — | Critical • retain off state and 503, zero calls
Notifications and Socket.IO | NotificationsPage, App | notification, index.ts | Notification, User | notifications, socket rooms | 1,4 | High • compare read state and room isolation
Scheduled jobs | NotificationsPage, TasksPage | services/notification-scheduler.service.ts | Task, Lead, Invoice, StockItem | internal cron, notifications | 4 related | High • fake clock, count six registrations and deduplicate
Maps, S3, WhatsApp and SendGrid | VisitMap, CustomerPage, Campaigns | google-maps, document, webhook | Document, Visit, Campaign | google-maps, documents, webhooks | 1,4 partial | Critical • mock all network calls, compare signature rejection and no dispatch

## Phase 1B executed coverage

This evidence supersedes pending and DB-deferred labels above for the listed scenarios only. Unlisted checks remain static or pending. All tests ran with the original code and synthetic inputs. No future marketing-on comparison was possible.

Area | Method | Result
---|---|---
Authentication and roles | Browser logins, sign-out, route redirect, API invalid credentials, foreign role and refresh rejection | PASS, all ten roles, see 10
Campaign and template | PostgreSQL integration tests and live create, edit, draft and blocked status requests | PASS, both disabled actions 503 and zero sent
Dealer scope | Company campaign requested by dealer admin, dealer dashboard count | PASS for sampled scope, 404 and zero customers
Calling and sales | API creation, duplicate, call log, conversion, coordinates, visit, check-in, outcome, proposal and close | PASS including duplicate and missing profile guards
Documentation and survey | API assignment, premature survey, approval, survey and BOM retrieval | PASS including 409 before approval
Warehouse and installation | API invalid stock, opening stock, dispatch, delivery and completion | PASS, 20 units reduced to 10
Finance and completion | API payment and Prisma readback | PASS, 200000 due settled, invoice PAID and customer COMPLETED
Solar, money and workforce | Existing calculator, money, hierarchy, workflow and escalation suites, authenticated task and escalation lists | PASS for tested cases only
Scheduler and realtime | Normal server logs, Socket.IO polling handshake and security tests | PASS for initialization and sampled behavior
External integration and queues | No provider calls or active Redis | BLOCKED for live integration, disabled paths retained
