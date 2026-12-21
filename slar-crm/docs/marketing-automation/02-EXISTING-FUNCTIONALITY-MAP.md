# Existing functionality map

Read with 04 for workflow risks. Static inventory of literal routes. Child paths resolve under their parent in frontend/src/App.tsx. Middleware and feature flags still apply.

## Backend mounts in registration order

Paths relative to backend/src. Multiple routers share proposals, invoices and payments.

Mount | Router | Controller imports | Method and relative path
---|---|---|---
/api/auth | ./routes/auth.routes.ts | controllers/auth.controller.ts | POST /login, POST /refresh, GET /me, POST /change-password, POST /logout
/api/campaigns | ./routes/campaign.routes.ts | controllers/campaign.controller.ts | GET /, POST /, GET /:id, PATCH /:id/status, DELETE /:id
/api/templates | ./routes/template.routes.ts | controllers/template.controller.ts | GET /, POST /, GET /:id, PUT /:id, DELETE /:id
/api/raw-leads | ./routes/rawLead.routes.ts | controllers/rawLead.controller.ts, controllers/excel.controller.ts | GET /, GET /dashboard-stats, POST /, POST /bulk, POST /parse-excel, GET /:id, PATCH /:id, POST /:id/call-log, POST /:id/convert
/api/webhooks | ./routes/webhook.routes.ts | controllers/webhook.controller.ts | ALL /whatsapp, POST /sendgrid
/api/zones | ./routes/zone.routes.ts | controllers/zone.controller.ts | GET /, POST /, PUT /:id, DELETE /:id, GET /:id/salespersons
/api/leads | ./routes/lead.routes.ts | controllers/lead.controller.ts | GET /, GET /export/csv, GET /:id, POST /, POST /bulk-upload, PATCH /:id, POST /:id/call-log
/api/visits | ./routes/visit.routes.ts | controllers/visit.controller.ts | GET /, POST /, GET /my-route, GET /dashboard-stats, GET /calendar, GET /:id, PATCH /:id, DELETE /:id, GET /:id/form, PUT /:id/form, POST /:id/complete, POST /:id/outcome, POST /:id/documents, POST /:id/checkin, GET /:id/checkin-status
/api/solar-engine | ./routes/solar-engine.routes.ts |  | POST /size, POST /calculate, GET /panels, GET /inverters, GET /proposal-config, GET /subsidy-slabs, POST /shading-report, GET /sun-position, PUT /subsidy-slabs
/api/proposals | ./routes/proposal-chatbot.routes.ts | controllers/proposal-chatbot.controller.ts | POST /chatbot/message, POST /chatbot/transcribe, GET /public/:token, GET /public/:token/pdf, POST /public/:token/accept, POST /:id/generate-link, GET /:id/chatbot-analytics
/api/proposals | ./routes/proposal.routes.ts | controllers/proposal.controller.ts | GET /analytics, POST /compare, GET /lead/:leadId, GET /:id, GET /:id/pdf, POST /, POST /:id/revise, POST /:id/accept, POST /:id/send
/api/admin/solar-config | ./routes/solar-config.routes.ts | controllers/solar-config.controller.ts | GET /panels, POST /panels, POST /panels/import, DELETE /panels/:id, GET /inverters, POST /inverters, DELETE /inverters/:id, GET /pricing, PATCH /pricing, GET /subsidy, PATCH /subsidy, GET /template, PATCH /template
/api/invoices | ./routes/invoice.routes.ts | controllers/invoice.controller.ts | POST /close-deal, POST /close-deal/preview, GET /customer/:customerId, GET /:id, GET /:id/pdf, POST /:id/send
/api/payments | ./routes/payment.routes.ts | controllers/payment.controller.ts | GET /customer/:customerId, POST /, PUT /:id
/api/customers | ./routes/customer.routes.ts | controllers/customer.controller.ts | GET /, GET /:id, PATCH /:id, PATCH /:id/assign-documentation, POST /:id/cancel
/api/documentation | ./routes/documentation.routes.ts | controllers/documentation.controller.ts | GET /my-customers, GET /checklist/:customerId, PATCH /checklist/:customerId
/api/documents | ./routes/document.routes.ts | controllers/document.controller.ts | GET /customer/:customerId/download-all, GET /:id/download, DELETE /:id, POST /customer/:customerId/agreement, POST /upload
/api/installation | ./routes/installation.routes.ts | controllers/installation.controller.ts | GET /my-customers, GET /my-route, GET /dispatches, POST /dispatches/:dispatchId/confirm, POST /:customerId/complete
/api/site-surveys | ./routes/site-survey.routes.ts | controllers/site-survey.controller.ts | POST /, GET /:customerId
/api/bom | ./routes/bom.routes.ts | controllers/bom.controller.ts | GET /:customerId
/api/warehouse | ./routes/warehouse.routes.ts | controllers/warehouse.controller.ts | GET /stock, POST /stock, PUT /stock/:id, POST /stock/:id/transaction, GET /transactions, GET /pipeline, POST /dispatch/:customerId, GET /alerts
/api/accounts | ./routes/finance.routes.ts | controllers/finance.controller.ts | GET /summary, GET /receivables, GET /monthly-collection, GET /customer/:customerId/financial
/api/invoices | ./routes/finance.routes.ts | controllers/finance.controller.ts | GET /, PATCH /:id, POST /:id/mark-overdue
/api/payments | ./routes/finance.routes.ts | controllers/finance.controller.ts | GET /report, GET /export
/api/project-head | ./routes/project-head.routes.ts | controllers/project-head.controller.ts | GET /kanban, GET /escalations, GET /team-performance, GET /customer/:id/progress, POST /customer/:id/notes, POST /customer/:id/resolve, POST /reassign, GET /reports
/api/admin | ./routes/admin.routes.ts | controllers/admin.controller.ts | GET /users, POST /users, PUT /users/:id, DELETE /users/:id, POST /users/:id/reset-password, GET /dealers, POST /dealers, PATCH /dealers/:id, GET /dashboard, GET /config, PUT /config, GET /audit, GET /health
/api/dealer | ./routes/dealer.routes.ts | controllers/dealer.controller.ts | GET /dashboard, GET /settings, GET /team, POST /team, PUT /team/:id, DELETE /team/:id, POST /team/:id/reset-password, PUT /settings
/api/users | ./routes/user.routes.ts | controllers/user.controller.ts | GET /, GET /me/preferences, PUT /me/preferences
/api/tasks | ./routes/task.routes.ts | controllers/task.controller.ts | GET /, GET /stats, GET /:id, POST /, PUT /:id, DELETE /:id
/api/notifications | ./routes/notification.routes.ts | controllers/notification.controller.ts, controllers/test-notification.controller.ts | GET /, PATCH /read-all, PATCH /:id/read, DELETE /clear, DELETE /:id
/api/team | ./routes/team-hierarchy.routes.ts | controllers/team-hierarchy.controller.ts | GET /hierarchy/tree, GET /hierarchy/check-supervision, POST /hierarchy/update, GET /hierarchy/:userId/structure, GET /hierarchy/:userId/reports, GET /hierarchy/:userId/ancestors, GET /hierarchy/:userId/siblings, GET /hierarchy/:userId/descendants
/api/performance | ./routes/performance.routes.ts | controllers/performance.controller.ts | GET /me, GET /users/:userId, GET /users/:userId/history, POST /users/:userId/snapshot, GET /team/:supervisorId, GET /team/:supervisorId/alerts
/api/escalations | ./routes/escalation.routes.ts | controllers/escalation.controller.ts | GET /, POST /check, POST /tasks/:taskId, PATCH /:id/acknowledge, PATCH /:id/resolve, GET /rules, PUT /rules
/api/ai-voice-campaigns | ./routes/ai-voice-campaign.routes.ts | controllers/ai-voice-campaign.controller.ts | POST /webhook/:callId, POST /, GET /, GET /:id, DELETE /:id, POST /:id/upload, POST /:id/start, POST /:id/pause, POST /:id/resume, GET /:id/stats, GET /:id/calls, GET /calls/:callId, POST /calls/:callId/convert
/api/google-maps | ./routes/google-maps.routes.ts | controllers/google-maps.controller.ts | GET /places/autocomplete, GET /geocode, POST /tiles/session, GET /solar/building-insights, GET /solar/data-layers, GET /solar/geotiff, GET /elevation, GET /timezone, POST /aerial-view/lookup
/api/travel-logs | ./routes/travel-log.routes.ts | controllers/travel-log.controller.ts | POST /bulk-approve, PATCH /:id/segment/:index
/api/system-settings | ./routes/system-setting.routes.ts | controllers/system-setting.controller.ts | GET /
/api/attendance | ./routes/attendance.routes.ts | controllers/attendance.controller.ts | POST /mark, POST /record, GET /matrix
/api/holidays | ./routes/holiday.routes.ts | controllers/holiday.controller.ts | GET /, POST /, DELETE /:id
/api/payroll | ./routes/payroll.routes.ts | controllers/payroll.controller.ts | GET /
/api/solar-projects | ./routes/solar-project.routes.ts | controllers/solar-project.controller.ts | POST /, GET /:id

## Browser routes in source order

`/` → `/login` → `/calling-staff` → `dashboard` → `campaigns` → `campaigns/:id` → `templates` → `raw-leads` → `ai-voice-campaigns` → `ai-voice-campaigns/:id` → `tasks` → `/admin` → `dashboard` → `team` → `dealers` → `users` → `settings` → `solar-config` → `audit` → `attendance` → `tasks` → `/project-head` → `dashboard` → `kanban` → `team` → `escalations` → `tasks` → `/documentation` → `dashboard` → `customers` → `tasks` → `/warehouse` → `dashboard` → `inventory` → `pipeline` → `history` → `tasks` → `/installation` → `dashboard` → `map` → `customers` → `survey/:customerId` → `complete/:customerId` → `tasks` → `/accountant` → `dashboard` → `receivables` → `invoices` → `payments` → `petrol-claims` → `payroll` → `attendance` → `tasks` → `/salesperson` → `dashboard` → `leads` → `leads/:id` → `route` → `customer` → `visits/:id` → `solar-designer` → `tasks` → `/solar-designer` → `/studio/:designId?` → `/demo` → `/demo/solar-designer` → `/demo/studio` → `/proposal/view/:token` → `/dealer` → `dashboard` → `my-customers` → `team` → `attendance` → `settings` → `tasks` → `/customer/:id` → `/notifications` → `*`

## Frontend component imports

- ./pages/notifications/NotificationsPage
- ./pages/dealer/DealerDashboard
- ./pages/dealer/DealerTeam
- ./pages/dealer/DealerSettings
- ./pages/documentation/MyCustomers
- ./pages/calling-staff/Dashboard
- ./pages/calling-staff/Campaigns
- ./pages/calling-staff/CampaignDetail
- ./pages/calling-staff/Templates
- ./pages/calling-staff/RawLeads
- ./pages/ai-voice/AIVoiceComingSoon
- ./pages/salesperson/SalesDashboard
- ./pages/salesperson/LeadsBoard
- ./pages/salesperson/VisitMap
- ./pages/salesperson/VisitDetail
- ./pages/salesperson/SolarDesigner
- ./pages/salesperson/LeadDetail
- ./pages/salesperson/CustomerBoard
- ./pages/solar-designer/index
- ./pages/solar-designer/StudioPage
- ./pages/DemoLanding
- ./pages/admin/AdminSolarConfig
- ./pages/public/ProposalViewer
- ./pages/admin/Dashboard
- ./pages/admin/TeamArchitecture
- ./pages/admin/DealerManagement
- ./pages/admin/UserManagement
- ./pages/admin/SystemSettings
- ./pages/admin/AuditTrail
- ./pages/admin/AdminAttendance
- ./pages/project-head/Dashboard
- ./pages/project-head/KanbanBoard
- ./pages/project-head/TeamPerformance
- ./pages/project-head/EscalationLog
- ./pages/documentation/Dashboard
- ./pages/warehouse/Dashboard
- ./pages/warehouse/StockInventory
- ./pages/warehouse/Pipeline
- ./pages/warehouse/StockHistory
- ./pages/installation/Dashboard
- ./pages/installation/InstallationMap
- ./pages/installation/MyCustomers
- ./pages/installation/SiteSurveyForm
- ./pages/installation/InstallationComplete
- ./pages/accountant/Dashboard
- ./pages/accountant/Receivables
- ./pages/accountant/InvoiceCenter
- ./pages/accountant/PaymentHistory
- ./pages/accountant/PetrolClaims
- ./pages/accountant/Payroll
- ./pages/tasks/TasksPage
- ./pages/NotFound
- ./pages/customer/CustomerPage

## Schema reference

Selected declarations from backend/prisma/schema.prisma. Field names preserve relation direction.

- **User** — id, email, password, name, phone, role, dealerId, zoneId, isActive, language, createdAt, updatedAt, lastLoginAt, profilePhoto, monthlySalary, dealer, zone, adminDealers, campaigns, campaignTemplates, rawLeadsAssigned, salesLeads, callingLeads, callsMade, visitsAssigned, visitsScheduled, proposalsCreated, salesCustomers, docCustomers, instCustomers, accCustomers, documents, invoices, payments, docChecklists, surveys, stockTx, dispatches, notifications, timelineEvents, escalationsAssigned, escalationsNotified, attendanceLogs, dailyAttendances, tasksCreated, tasksAssigned, hierarchy, subordinates, performanceSnapshots, aiVoiceCampaigns, travelLogs, solarProjects
- **Dealer** — id, companyName, contactName, email, phone, address, isActive, createdAt, adminUserId, adminUser, users, campaigns, templates, rawLeads, leads, customers, stockItems, aiVoiceCampaigns
- **Zone** — id, name, coordinates, city, parentZoneId, parentZone, childZones, users, leads, customers
- **Campaign** — id, name, type, status, templateId, createdBy, dealerId, startedAt, completedAt, totalContacts, sent, delivered, opened, failed, template, creator, dealer, rawLeads
- **CampaignTemplate** — id, name, type, subject, body, variables, createdBy, dealerId, creator, dealer, campaigns
- **RawLead** — id, name, phone, email, address, city, pincode, source, campaignId, assignedTo, status, followUpAt, dealerId, createdAt, campaign, assignee, dealer, leads, timelineEvents, aiVoiceCalls
- **Lead** — id, leadCode, rawLeadId, customerId, name, phone, email, address, city, pincode, lat, lng, assignedSalesperson, assignedCallingStaff, zoneId, status, dealerId, createdAt, updatedAt, lostReason, rawLead, salesperson, callingStaff, zone, dealer, customer, visits, proposals, documents, timelineEvents
- **CallLog** — id, entityType, entityId, calledBy, callType, disposition, notes, followUpAt, duration, createdAt, caller
- **Visit** — id, leadId, customerId, visitType, scheduledAt, scheduledEndAt, address, lat, lng, status, assignedTo, scheduledBy, checkInAt, checkInLat, checkInLng, checkInDistance, notes, createdAt, lead, customer, assignee, scheduler, siteSurveys, attendanceLogs
- **SolarProposal** — id, leadId, customerId, createdBy, arka360ProjectId, arka360Url, systemSizeKw, panelBrand, panelModel, panelCount, panelWattage, inverterBrand, inverterModel, inverterCapacity, structureType, legs, isDCR, roofType, annualGeneration, co2Savings, totalCost, subsidyAmount, subsidyScheme, loanApplicable, loanAmount, loanTenure, emi, netCost, status, sentAt, createdAt, model3dUrl, versionNumber, isActive, parentProposalId, acceptedAt, publicToken, publicTokenExpiresAt, viewCount, lastViewedAt, lead, customer, creator, parentProposal, revisions, chatbotConversations
- **Customer** — id, customerCode, leadId, name, phone, altPhone, email, address, city, pincode, lat, lng, aadhaarNumber, electricityConsumerNo, sanctionedLoad, zoneId, assignedSalesperson, assignedDocumentation, assignedInstallation, assignedAccountant, dealerId, status, createdAt, updatedAt, leads, zone, salesperson, documentationUser, installationUser, accountantUser, dealer, visits, proposals, documents, invoices, payments, docChecklist, siteSurveys, bomItems, stockTransactions, dispatches, timelineEvents, escalationLogs
- **Document** — id, customerId, leadId, type, url, uploadedBy, createdAt, customer, lead, uploader
- **Invoice** — id, invoiceNumber, customerId, items
- **Payment** — id, customerId, invoiceId, amount, paymentDate, mode, transactionRef, milestone, recordedBy, notes, createdAt, customer, invoice, recorder
- **DocumentationChecklist** — id, customerId, pmSuryaAppNo, pmSuryaStatus, cmSchemeApplicable, cmSchemeAppNo, cmSchemeStatus, loanApplicable, loanAppNo, loanStatus, netMeteringAppNo, netMeteringStatus, assignedTo, completedAt, updatedAt, customer, assignee
- **SiteSurvey** — id, customerId, visitId, conductedBy, roofDimensions, roofType, shadowAnalysis, panelCount, inverterCount, inverterModel, structureDetails, cableLength, earthingRequired, specialNotes, bomGenerated, completedAt, customer, visit, conductor, bomItems
- **BOMItem** — id, siteSurveyId, customerId, itemName, sku, category, quantity, unit, status, siteSurvey, customer
- **StockItem** — id, name, sku, category, quantity, unit, lowStockThreshold, dealerId, dealer, transactions
- **StockTransaction** — id, stockItemId, type, quantity, reference, notes, performedBy, customerId, createdAt, stockItem, performer, customer
- **Dispatch** — id, customerId, dispatchedBy, items, status, dispatchedAt, notes, customer, dispatcher
- **Notification** — id, userId, type, title, message, isRead, entityType, entityId, createdAt, user
- **TimelineEvent** — id, customerId, leadId, rawLeadId, eventType, description, performedBy, metadata, createdAt, customer, lead, rawLead, performer
- **EscalationLog** — id, customerId, taskType, delayDays, notifiedAt, resolved, taskId, fromUserId, toUserId, escalationLevel, reason, triggeredAt, resolvedAt, status, customer, task, assignee, notifier
- **AttendanceLog** — id, userId, visitId, checkInAt, lat, lng, distance, createdAt, user, visit
- **DailyAttendance** — id, userId, date, status, checkInAt, lat, lng, locationType, notes, createdAt, updatedAt, user
- **Holiday** — id, date, name, createdAt
- **ChatbotConversation** — id, proposalId, proposal, userMessage, botResponse, language, wasOutOfScope, createdAt
- **Task** — id, title, description, priority, status, dueDate, createdBy, assignedTo, completedAt, createdAt, updatedAt, creator, assignee, escalations
- **TeamHierarchy** — id, userId, supervisorId, level, path, isActive, createdAt, updatedAt, user, supervisor
- **PerformanceSnapshot** — id, userId, snapshotDate, taskCompletionRate, averageResponseTime, overdueTaskCount, qualityScore, calculatedAt, createdAt, user
- **AIVoiceCampaign** — id, name, description, scriptTemplate, createdBy, dealerId, status, totalCalls, completedCalls, successfulCalls, failedCalls, startedAt, completedAt, createdAt, updatedAt, creator, dealer, calls
- **AIVoiceCall** — id, campaignId, name, phone, email, city, address, status, disposition, callDuration, transcript, conversationLogs, sessionId, recordingUrl, qualificationScore, propertyOwnership, monthlyBill, interestLevel, timeline, notes, convertedToRawLead, rawLeadId, scheduledAt, calledAt, completedAt, createdAt, updatedAt, campaign, rawLead
- **SystemSetting** — id, key, value, updatedAt, updatedBy
- **TravelLog** — id, userId, date, totalDistanceKm, petrolAmount, status, routeDetails, notes, createdAt, updatedAt, user
- **SolarProject** — id, name, lat, lng, designData, createdById, createdBy, createdAt, updatedAt

## Migration history

- 20260410133246_add_chatbot_support — 143 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411000000_add_task_management — 8 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411085115_add_user_hierarchy — 2 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411092025_add_team_hierarchy — 9 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411092026_add_hierarchy_constraints — 3 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411094923_add_performance_snapshot_table — 5 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411104227_extend_escalation_log_for_team_management — 12 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260411105147_add_escalation_status_enum — 2 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20260413000000_add_ai_voice_campaigns — 13 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
- 20261214000000_add_attendance_settings_travellog_solar_and_indexes — 23 CREATE TABLE, ALTER TABLE or CREATE INDEX statements
