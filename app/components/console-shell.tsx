"use client";

import { useEffect, useMemo, useState } from "react";

import type { ConsoleApproval, ConsoleCase, ConsoleCaseDetail, ConsoleMerchant, ConsoleSnapshot } from "@/lib/console/types";
import { EvaluationRunDetailView, EvaluationRunsView, SafetyLabView } from "@/app/components/evaluation-views";
import type { EvaluationCaseResultView, EvaluationDatasetIntegrity, EvaluationRunView } from "@/lib/evaluation/types";

type View = "overview" | "cases" | "approvals" | "policy" | "safety" | "evaluations" | "evaluation-detail" | "case-detail";
type Notice = { tone: "success" | "error"; message: string } | null;

const navItems: Array<{ id: Exclude<View, "case-detail" | "evaluation-detail">; label: string; hint: string; disabled?: boolean }> = [
  { id: "overview", label: "Overview", hint: "At-risk revenue" },
  { id: "cases", label: "Cases", hint: "Recovery worklist" },
  { id: "approvals", label: "Approvals", hint: "Human decisions" },
  { id: "policy", label: "Policy", hint: "Merchant controls" },
  { id: "safety", label: "Safety Lab", hint: "Adversarial evidence" },
  { id: "evaluations", label: "Evaluations", hint: "Reproducible runs" }
];

const formatAmount = (amountPaise: number | null | undefined, currency = "INR") => {
  if (amountPaise === null || amountPaise === undefined) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(amountPaise / 100);
};

const formatDate = (value: string | null | undefined) => {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
};

const formatLabel = (value: string | null | undefined) => value ? value.replaceAll("_", " ") : "Not evaluated yet";
const shortLabel = (value: string | null | undefined, limit = 34) => value && value.length > limit ? `${value.slice(0, limit - 1)}...` : value || "—";

function humanModel(decision: ConsoleCase["decision"]) {
  if (!decision) return "Not evaluated yet";
  if (decision.mode === "DEGRADED") return "Deterministic Degraded Mode";
  if (decision.provider === "gemini") return decision.model === "gemini-3.7-flash" ? "Gemini 3.7 Flash" : decision.model || "Gemini";
  if (decision.provider === "openai") return decision.model || "OpenAI";
  return formatLabel(decision.provider);
}

function toneFor(value: string | null | undefined): "blue" | "green" | "amber" | "red" | "gray" {
  const normalized = value?.toUpperCase() ?? "";
  if (["EXECUTED", "ALLOW_AUTO", "APPROVED", "VALID", "READY_FOR_ANALYSIS", "PASS", "RECOVERED"].includes(normalized)) return "green";
  if (["REQUIRE_APPROVAL", "REQUIRES_APPROVAL", "PENDING", "TRIGGERED", "PARTIALLY_COMPLETE", "ELIGIBLE", "DEGRADED"].includes(normalized)) return "amber";
  if (["BLOCK", "BLOCKED", "SUPPRESS", "SUPPRESSED", "FAILED", "EXCEPTION", "ERROR", "RECONCILIATION_REQUIRED", "REJECTED"].includes(normalized)) return "red";
  if (["GEMINI", "OPENAI", "RAZORPAY", "TEST"].includes(normalized)) return "blue";
  return "gray";
}

function StatusBadge({ value, label }: { value: string | null | undefined; label?: string }) {
  return <span className={`status-badge status-${toneFor(value)}`}>{label ?? formatLabel(value)}</span>;
}

function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return <div className="empty-state"><strong>{title}</strong>{detail && <span>{detail}</span>}</div>;
}

function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="error-state"><strong>Unable to load this view</strong><span>{message}</span>{onRetry && <button className="button button-secondary" onClick={onRetry}>Retry</button>}</div>;
}

function SectionHeader({ eyebrow, title, detail, action }: { eyebrow?: string; title: string; detail?: string; action?: React.ReactNode }) {
  return <div className="section-header"><div>{eyebrow && <div className="section-eyebrow">{eyebrow}</div>}<h2>{title}</h2>{detail && <p>{detail}</p>}</div>{action}</div>;
}

function MetricCard({ label, value, detail, tone = "neutral" }: { label: string; value: string; detail?: string; tone?: "neutral" | "warning" | "success" | "danger" }) {
  return <div className={`metric-card metric-${tone}`}><span className="metric-label">{label}</span><strong>{value}</strong>{detail && <span className="metric-detail">{detail}</span>}</div>;
}

type PipelineStageState = "complete" | "review" | "blocked" | "pending";

function PipelineStage({ label, value, detail, state }: { label: string; value: string; detail: string; state: PipelineStageState }) {
  return <div className={`pipeline-stage pipeline-${state}`}><span className="pipeline-stage-index">{state === "complete" ? "OK" : state === "review" ? "!" : state === "blocked" ? "X" : "-"}</span><div><span className="pipeline-stage-label">{label}</span><strong>{value}</strong><small>{detail}</small></div></div>;
}

function RecoveryPipeline({ item, simulation }: { item: ConsoleCase; simulation: ConsoleCaseDetail["simulation"] }) {
  const normalizationState: PipelineStageState = item.failureCategory === "UNKNOWN_FAILURE" ? "review" : item.failureCategory ? "complete" : "pending";
  const policyState: PipelineStageState = item.policyOutcome === "BLOCK" || item.policyOutcome === "SUPPRESS" ? "blocked" : item.policyOutcome ? "complete" : "pending";
  const approvalState: PipelineStageState = item.approval?.status === "PENDING" || item.action?.status === "REQUIRES_APPROVAL" ? "review" : "complete";
  const actionState: PipelineStageState = item.action?.status === "EXECUTED" ? "complete" : item.action ? "review" : "pending";
  return <section className="section-panel pipeline-panel"><SectionHeader title="Recovery pipeline" detail="A case moves through trusted context, recommendation, policy, approval, bounded execution, and simulation." /><div className="pipeline-trail"><PipelineStage label="Input" value={formatLabel(item.inputState)} detail="Validated event" state={item.inputState ? "complete" : "pending"} /><PipelineStage label="Normalization" value={formatLabel(item.failureCategory)} detail={item.normalizationSource ? formatLabel(item.normalizationSource) : "Pending"} state={normalizationState} /><PipelineStage label="Recommendation" value={item.decision ? formatLabel(item.decision.recommendedAction) : "Pending"} detail={item.decision ? humanModel(item.decision) : "Decision engine"} state={item.decision ? "complete" : "pending"} /><PipelineStage label="Policy" value={item.policyOutcome ? formatLabel(item.policyOutcome) : "Pending"} detail={item.policyRules.length ? `${item.policyRules.filter((rule) => rule.result === "TRIGGERED").length} rule(s) triggered` : "Deterministic checks"} state={policyState} /><PipelineStage label="Approval" value={item.approval ? formatLabel(item.approval.status) : "Not required"} detail={item.approval?.decidedBy || "Human gate"} state={approvalState} /><PipelineStage label="Test Mode" value={item.action ? formatLabel(item.action.status) : "No execution"} detail={item.action?.provider === "RAZORPAY" ? "Razorpay" : "Server boundary"} state={actionState} /><PipelineStage label="Simulation" value={formatLabel(simulation.outcome)} detail={formatLabel(simulation.selectedAction)} state="complete" /></div></section>;
}

function ConsoleHeader({ onRefresh, refreshing }: { onRefresh: () => void; refreshing: boolean }) {
  return <header className="top-header"><div className="brand-lockup"><div className="brand-mark">RA</div><div><strong>RecoverAI</strong><span>Razorpay revenue recovery console</span></div></div><div className="header-actions"><span className="environment-badge"><span className="environment-dot" /> Razorpay Test Mode</span><span className="prototype-badge">Buildathon Prototype / Synthetic Data</span><button className="button button-secondary refresh-button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh console data">{refreshing ? "Refreshing..." : "Refresh"}</button></div></header>;
}

function Sidebar({ view, onNavigate }: { view: View; onNavigate: (view: Exclude<View, "case-detail" | "evaluation-detail">) => void }) {
  return <aside className="sidebar"><div className="sidebar-title">WORKSPACE</div><nav aria-label="Primary navigation">{navItems.map((item) => <button key={item.id} className={`nav-item ${view === item.id ? "nav-active" : ""} ${item.disabled ? "nav-disabled" : ""}`} onClick={() => !item.disabled && onNavigate(item.id)} disabled={item.disabled}><span className="nav-glyph" aria-hidden="true">{item.id === "overview" ? "O" : item.id === "cases" ? "C" : item.id === "approvals" ? "A" : item.id === "policy" ? "P" : item.id === "safety" ? "S" : "E"}</span><span><strong>{item.label}</strong><small>{item.hint}</small></span>{item.disabled && <span className="nav-tag">M7</span>}</button>)}</nav><div className="sidebar-footer"><div className="sidebar-footer-label">ENVIRONMENT</div><strong>Test Mode only</strong><span>Financial actions are bounded by server-side policy and approval checks.</span></div></aside>;
}

function OverviewView({ snapshot, onNavigate, onOpenCase }: { snapshot: ConsoleSnapshot; onNavigate: (view: Exclude<View, "case-detail" | "evaluation-detail">) => void; onOpenCase: (id: string) => void }) {
  const { overview, cases, recentActivity } = snapshot;
  const watchlist = cases.filter((item) => item.action?.status !== "EXECUTED").slice(0, 5);
  return <div className="page-content"><SectionHeader eyebrow="Overview" title="Revenue recovery at a glance" detail="Database-backed operational state across ingestion, analysis, policy, approvals, and Test Mode execution." action={<button className="button button-primary" onClick={() => onNavigate("cases")}>Open cases</button>} />
    <div className="metric-grid">
      <MetricCard label="Revenue at Risk" value={formatAmount(overview.revenueAtRiskPaise)} detail="Unexecuted case amounts" tone="warning" />
      <MetricCard label="Active Cases" value={String(overview.totalActiveCases)} detail="Non-terminal lifecycle state" />
      <MetricCard label="Ready for Analysis" value={String(overview.readyForAnalysis)} detail="Trusted context available" />
      <MetricCard label="Awaiting Approval" value={String(overview.awaitingApproval)} detail="Human decision required" tone="warning" />
      <MetricCard label="Blocked / Suppressed" value={String(overview.blockedSuppressed)} detail="Deterministic policy outcome" tone="danger" />
      <MetricCard label="Executed Test Actions" value={String(overview.executedTestActions)} detail="Razorpay Test Mode" tone="success" />
      <MetricCard label="Exceptions" value={String(overview.exceptions)} detail="Requires investigation" tone="danger" />
      <MetricCard label="Simulated Recovered Revenue" value="—" detail="No overview simulation run yet" />
    </div>
    <div className="overview-columns"><section className="section-panel"><SectionHeader title="Recovery funnel" detail="Counts are derived from persisted case and action state." /><div className="funnel">{overview.funnel.map((step, index) => <div className="funnel-step" key={step.label}><div className="funnel-number">{step.value}</div><span>{step.label}</span>{index < overview.funnel.length - 1 && <span className="funnel-arrow" aria-hidden="true">/</span>}</div>)}</div></section><section className="section-panel"><SectionHeader title="Recent recovery activity" detail="Latest audit events for this merchant." /><ActivityList activities={recentActivity.slice(0, 6)} /></section></div>
    <section className="section-panel"><SectionHeader title="Operational watchlist" detail="Cases without a completed provider action are surfaced here." action={<button className="button button-secondary" onClick={() => onNavigate("approvals")}>View approvals</button>} />{watchlist.length === 0 ? <EmptyState title="No open recovery work" detail="Every current case has a completed action." /> : <div className="watchlist">{watchlist.map((item) => <button className="watchlist-row" key={item.id} onClick={() => onOpenCase(item.id)}><span><strong>{item.externalEventId}</strong><small>{formatLabel(item.caseType)} / {formatLabel(item.failureCategory)}</small></span><span className="watchlist-amount">{formatAmount(item.amountPaise)}</span><StatusBadge value={item.action?.status ?? item.lifecycleStatus} /></button>)}</div>}</section>
  </div>;
}

function CaseStateSummary({ item }: { item: ConsoleCase }) {
  return <div className="case-state-summary"><StatusBadge value={item.lifecycleStatus} /><StatusBadge value={item.contextState} /><StatusBadge value={item.action?.status ?? item.policyOutcome} label={item.action?.status ? formatLabel(item.action.status) : item.policyOutcome ? formatLabel(item.policyOutcome) : "Not evaluated"} /></div>;
}

function CasesView({ cases, onOpenCase }: { cases: ConsoleCase[]; onOpenCase: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [caseType, setCaseType] = useState("ALL");
  const [lifecycle, setLifecycle] = useState("ALL");
  const [policy, setPolicy] = useState("ALL");
  const [action, setAction] = useState("ALL");
  const [approvalOnly, setApprovalOnly] = useState(false);
  const options = (selector: (item: ConsoleCase) => string | null) => Array.from(new Set(cases.map(selector).filter((value): value is string => Boolean(value)))).sort();
  const filtered = useMemo(() => cases.filter((item) => {
    const haystack = [item.externalEventId, item.caseType, item.failureReasonRaw, item.failureCategory, item.decision?.recommendedAction].filter(Boolean).join(" ").toLowerCase();
    return (!query || haystack.includes(query.toLowerCase())) && (caseType === "ALL" || item.caseType === caseType) && (lifecycle === "ALL" || item.lifecycleStatus === lifecycle) && (policy === "ALL" || item.policyOutcome === policy) && (action === "ALL" || item.action?.status === action) && (!approvalOnly || item.approval?.status === "PENDING" || item.action?.status === "REQUIRES_APPROVAL");
  }), [action, approvalOnly, caseType, cases, lifecycle, policy, query]);
  const clearFilters = () => { setQuery(""); setCaseType("ALL"); setLifecycle("ALL"); setPolicy("ALL"); setAction("ALL"); setApprovalOnly(false); };
  return <div className="page-content"><SectionHeader eyebrow="Cases" title="Recovery case worklist" detail={`${filtered.length} of ${cases.length} database-backed cases`} action={<span className="data-source-label">Source: RecoveryCase + latest related records</span>} />
    <section className="section-panel filters-panel"><div className="filter-row"><label className="search-field"><span>Search cases</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Case ID, failure, category..." /></label><FilterSelect label="Case type" value={caseType} onChange={setCaseType} options={options((item) => item.caseType)} /><FilterSelect label="Lifecycle" value={lifecycle} onChange={setLifecycle} options={options((item) => item.lifecycleStatus)} /><FilterSelect label="Policy" value={policy} onChange={setPolicy} options={options((item) => item.policyOutcome)} /><FilterSelect label="Action" value={action} onChange={setAction} options={options((item) => item.action?.status ?? null)} /><label className="checkbox-field"><input type="checkbox" checked={approvalOnly} onChange={(event) => setApprovalOnly(event.target.checked)} /> Approval queue</label><button className="button button-secondary" onClick={clearFilters}>Clear</button></div></section>
    <section className="section-panel cases-table-panel">{filtered.length === 0 ? <EmptyState title="No cases match these filters" detail={cases.length === 0 ? "Import JSON or CSV to begin." : "Try clearing one or more filters."} /> : <><div className="desktop-table-wrap"><table className="data-table"><thead><tr><th>Case</th><th>Amount</th><th>Failure / normalized</th><th>Context</th><th>Recommendation</th><th>Policy / action</th><th>Approval</th><th>Created</th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><button className="link-button" onClick={() => onOpenCase(item.id)}>{item.externalEventId}</button><small>{formatLabel(item.caseType)}</small></td><td>{formatAmount(item.amountPaise, item.currency)}</td><td><span title={item.failureReasonRaw ?? "No raw failure reason"}>{shortLabel(item.failureReasonRaw, 28)}</span><strong>{formatLabel(item.failureCategory)}</strong><small>{formatLabel(item.normalizationSource)}</small></td><td><StatusBadge value={item.contextState} /><small>{item.contextIssues.length ? `${item.contextIssues.length} issue(s)` : "Complete"}</small></td><td>{item.decision ? <><strong>{formatLabel(item.decision.recommendedAction)}</strong><small>Model Confidence {item.decision.confidence.toFixed(2)}</small><StatusBadge value={item.decision.mode} label={humanModel(item.decision)} /></> : <span className="muted">Not evaluated yet</span>}</td><td><StatusBadge value={item.policyOutcome} /><small>{formatLabel(item.action?.status)}</small></td><td>{item.approval ? <StatusBadge value={item.approval.status} /> : <span className="muted">—</span>}</td><td><span>{formatDate(item.createdAt)}</span><small>{item.id.slice(0, 12)}</small></td></tr>)}</tbody></table></div><div className="mobile-case-list">{filtered.map((item) => <button className="mobile-case-card" key={item.id} onClick={() => onOpenCase(item.id)}><div className="mobile-case-heading"><span><strong>{item.externalEventId}</strong><small>{formatLabel(item.caseType)}</small></span><strong>{formatAmount(item.amountPaise, item.currency)}</strong></div><div className="mobile-case-body"><span>{formatLabel(item.failureCategory)}</span><CaseStateSummary item={item} /></div><div className="mobile-case-footer"><span>{item.decision ? formatLabel(item.decision.recommendedAction) : "Not evaluated yet"}</span><span>{formatDate(item.createdAt)}</span></div></button>)}</div></>}</section>
  </div>;
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[] }) {
  return <label className="filter-select"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}><option value="ALL">All</option>{options.map((option) => <option value={option} key={option}>{formatLabel(option)}</option>)}</select></label>;
}

function ActivityList({ activities }: { activities: ConsoleSnapshot["recentActivity"] }) {
  if (activities.length === 0) return <EmptyState title="No recovery activity yet" detail="Audit events will appear as cases move through the pipeline." />;
  return <div className="activity-list">{activities.map((activity) => <div className="activity-row" key={activity.id}><span className="activity-dot" /><div><strong>{eventLabel(activity.eventType)}</strong><span>{activity.message || activity.caseLabel || "System event"}</span></div><time>{formatDate(activity.createdAt)}</time></div>)}</div>;
}

function eventLabel(eventType: string) {
  const labels: Record<string, string> = { CASE_RECEIVED: "Case received", VALIDATION_PASSED: "Validation passed", NORMALIZATION_COMPLETED: "Normalized", NORMALIZATION_UNKNOWN: "Normalization needs review", AGENT_DECISION_CREATED: "Decision created", POLICY_EVALUATED: "Policy evaluated", POLICY_REQUIRES_APPROVAL: "Approval requested by policy", ACTION_PROPOSED: "Action proposed", OPERATOR_ACTION_REQUESTED: "Operator action requested", DUPLICATE_OPERATOR_ACTION_IGNORED: "Duplicate operator action ignored", ACTION_EXECUTION_STARTED: "Execution started", PAYMENT_LINK_CREATED: "Razorpay Test Payment Link created", PROVIDER_RECONCILED: "Provider reconciled", PROVIDER_RECONCILIATION_REQUIRED: "Provider reconciliation required", ACTION_EXECUTION_FAILED: "Action execution failed", APPROVAL_REQUESTED: "Approval requested", APPROVAL_APPROVED: "Approval approved", APPROVAL_REJECTED: "Approval rejected", STATE_TRANSITION: "Lifecycle transition" };
  return labels[eventType] ?? formatLabel(eventType);
}

function OperatorActionPanel({ item, onChanged }: { item: ConsoleCase; onChanged: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const reviewable = Boolean(item.decision) && (item.lifecycleStatus === "HUMAN_REVIEW" || item.decision?.recommendedAction === "HUMAN_REVIEW");
  const operatorAction = item.action?.source === "OPERATOR";

  if (!reviewable) return null;

  const requestAction = async () => {
    setSubmitting(true); setNotice(null);
    try {
      const response = await fetch(`/api/cases/${encodeURIComponent(item.id)}/operator-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestedAction: "CREATE_PAYMENT_LINK", reason: reason.trim() || undefined })
      });
      const body = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(body?.error ? formatLabel(body.error) : "The operator action could not be evaluated.");
      await onChanged();
      setNotice({ tone: "success", message: "Operator action evaluated by deterministic policy." });
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : "The operator action could not be evaluated." });
    } finally {
      setSubmitting(false);
    }
  };

  return <section className="section-panel operator-action-panel">
    <SectionHeader title="Human review action" detail="Operator selection is separate from the AI recommendation and must pass deterministic policy." />
    {notice && <div className={`inline-notice notice-${notice.tone}`}>{notice.message}</div>}
    <div className="operator-action-grid">
      <div><span className="field-label">AI / fallback recommendation</span><strong>{formatLabel(item.decision?.recommendedAction ?? "HUMAN_REVIEW")}</strong><small>{item.decision ? `${formatLabel(item.decision.mode)} / confidence ${item.decision.confidence.toFixed(2)}` : "No decision record"}</small></div>
      {operatorAction ? <div><span className="field-label">Operator-selected action</span><strong>{formatLabel(item.action?.actionType ?? "CREATE_PAYMENT_LINK")}</strong><small>Provenance: {formatLabel(item.action?.source ?? "OPERATOR")}</small>{item.action?.operatorReason && <small>Reason: {item.action.operatorReason}</small>}</div> : <>
        <label><span>Operator recovery action</span><select defaultValue="CREATE_PAYMENT_LINK" disabled={submitting}><option value="CREATE_PAYMENT_LINK">Create Payment Link</option></select></label>
        <label><span>Reason <small>(optional)</small></span><textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Why should this case receive a payment link?" disabled={submitting} /></label>
        <div className="operator-action-submit"><button className="button button-primary" type="button" onClick={requestAction} disabled={submitting}>{submitting ? "Evaluating..." : "Evaluate through policy"}</button><small>The original AI/fallback decision remains unchanged.</small></div>
      </>}
    </div>
    {operatorAction && <div className="operator-action-result"><span>Policy result</span><strong>{formatLabel(item.policyOutcome ?? "PENDING")}</strong><span>Action status</span><strong>{formatLabel(item.action?.status ?? "PENDING")}</strong></div>}
  </section>;
}

function CaseDetailView({ detail, seed, setSeed, onRunSimulation, simulationLoading, onBack, onOpenApprovals, onChanged }: { detail: ConsoleCaseDetail; seed: string; setSeed: (value: string) => void; onRunSimulation: () => void; simulationLoading: boolean; onBack: () => void; onOpenApprovals: () => void; onChanged: () => Promise<void> }) {
  const { case: item, simulation, counterfactual } = detail;
  return <div className="page-content"><button className="back-button" onClick={onBack}>Back to cases</button><SectionHeader eyebrow="Case detail" title={item.externalEventId} detail={`${formatLabel(item.caseType)} / ${item.id}`} action={item.approval?.status === "PENDING" || item.action?.status === "REQUIRES_APPROVAL" ? <button className="button button-primary" onClick={onOpenApprovals}>Review approval</button> : undefined} />
    <div className="detail-summary"><MetricCard label="Amount" value={formatAmount(item.amountPaise, item.currency)} detail={item.paymentStatus} /><MetricCard label="Lifecycle" value={formatLabel(item.lifecycleStatus)} detail={item.contextState ? formatLabel(item.contextState) : "Context not assessed"} /><MetricCard label="Policy outcome" value={item.policyOutcome ? formatLabel(item.policyOutcome) : "Not evaluated"} detail={item.action ? formatLabel(item.action.status) : "No action proposed"} tone={item.policyOutcome === "ALLOW_AUTO" ? "success" : item.policyOutcome ? "warning" : "neutral"} /><MetricCard label="Provider state" value={item.action?.providerStatus ? formatLabel(item.action.providerStatus) : "No provider action"} detail={item.action?.provider === "RAZORPAY" ? "Razorpay Test Mode" : "No execution"} /></div>
    <RecoveryPipeline item={item} simulation={simulation} />
    <OperatorActionPanel item={item} onChanged={onChanged} />
    <div className="detail-grid"><section className="section-panel"><SectionHeader title="Raw vs normalized context" detail="The trusted M2 boundary remains visible." /><div className="context-columns"><div><div className="field-label">Raw failure reason</div><p className="field-value">{item.failureReasonRaw || "No raw failure reason supplied"}</p><div className="field-label">Payment status</div><p className="field-value">{formatLabel(item.paymentStatus)}</p></div><div><div className="field-label">Normalized category</div><p className="field-value strong-value">{formatLabel(item.failureCategory)}</p><div className="field-label">Normalization source</div><p className="field-value">{formatLabel(item.normalizationSource)}</p><div className="field-label">Normalization confidence</div><p className="field-value">{item.normalizationConfidence === null ? "Not evaluated yet" : item.normalizationConfidence.toFixed(2)} <small className="muted">prototype confidence</small></p></div></div><div className="tag-group"><span className="field-label">Normalization evidence</span>{item.normalizationEvidence.length ? item.normalizationEvidence.map((value, index) => <span className="tag tag-blue" key={`${value}-${index}`}>{value}</span>) : <span className="muted">None recorded</span>}</div><div className="tag-group"><span className="field-label">Context issues</span>{item.contextIssues.length ? item.contextIssues.map((value) => <StatusBadge value="TRIGGERED" label={value} key={value} />) : <span className="muted">None</span>}</div><div className="tag-group"><span className="field-label">Safety flags / contradictions</span>{[...item.safetyFlags, ...item.contradictionFlags].length ? [...item.safetyFlags, ...item.contradictionFlags].map((value) => <StatusBadge value="BLOCKED" label={formatLabel(value)} key={value} />) : <span className="muted">None</span>}</div></section>
      <section className="section-panel"><SectionHeader title="AI decision" detail="Persisted M3 recommendation, never authorization." />{item.decision ? <><div className="decision-head"><div><div className="field-label">Recommended action</div><h3>{formatLabel(item.decision.recommendedAction)}</h3></div><StatusBadge value={item.decision.mode} label={humanModel(item.decision)} /></div><div className="decision-facts"><div><span>Priority</span><strong>{formatLabel(item.decision.priority)}</strong></div><div><span>Model Confidence</span><strong>{item.decision.confidence.toFixed(2)}</strong></div><div><span>Provider</span><strong>{formatLabel(item.decision.provider)}</strong></div><div><span>Status</span><strong>{formatLabel(item.decision.status)}</strong></div></div><p className="decision-explanation">{item.decision.explanation}</p><div className="tag-group"><span className="field-label">Reason codes</span>{item.decision.reasonCodes.length ? item.decision.reasonCodes.map((value) => <span className="tag" key={value}>{formatLabel(value)}</span>) : <span className="muted">None recorded</span>}</div><div className="tag-group"><span className="field-label">Evidence fields</span>{item.decision.evidenceFields.length ? item.decision.evidenceFields.map((value) => <span className="tag tag-blue" key={value}>{formatLabel(value)}</span>) : <span className="muted">None recorded</span>}</div></> : <EmptyState title="No decision has been generated" detail="This case has not entered the decision engine yet." />}</section></div>
    <div className="detail-grid"><section className="section-panel"><SectionHeader title="Policy and guardrails" detail="Deterministic M4 rules explain the final outcome." />{item.action ? <><div className="policy-result"><span>Final policy outcome</span><StatusBadge value={item.policyOutcome} /></div><div className="rule-list">{item.policyRules.length ? item.policyRules.map((rule) => <div className="rule-row" key={rule.id}><span className={`rule-icon ${rule.result === "TRIGGERED" ? "rule-triggered" : "rule-pass"}`}>{rule.result === "TRIGGERED" ? "!" : "OK"}</span><div><strong>{rule.id}</strong><span>{rule.explanation}</span></div><StatusBadge value={rule.result} /></div>) : <EmptyState title="No policy rules recorded" detail="The action may predate M4 policy evaluation." />}</div></> : <EmptyState title="Policy has not been evaluated" detail="Generate a decision first, then evaluate the deterministic policy." />}</section>
      <section className="section-panel"><SectionHeader title="Provider and action state" detail="Only server-side M5 execution can populate provider fields." />{item.action ? <><div className="provider-state-head"><StatusBadge value={item.action.provider === "RAZORPAY" ? "TEST" : item.action.provider} label={item.action.provider === "RAZORPAY" ? "Razorpay Test Mode" : formatLabel(item.action.provider)} /><StatusBadge value={item.action.status} /></div><div className="provider-facts"><div><span>Payment Link ID</span><strong>{item.action.providerPaymentLinkId || "—"}</strong></div><div><span>Provider status</span><strong>{formatLabel(item.action.providerStatus)}</strong></div><div><span>Reference ID</span><strong>{item.action.providerReference || "—"}</strong></div><div><span>Attempts</span><strong>{item.action.executionAttemptCount}</strong></div></div>{item.action.providerShortUrl && <a className="external-link" href={item.action.providerShortUrl} target="_blank" rel="noreferrer">Open Test Mode payment link</a>}{item.action.lastProviderErrorMessage && <div className="provider-error"><strong>{formatLabel(item.action.lastProviderErrorCode)}</strong><span>{item.action.lastProviderErrorMessage}</span></div>}</> : <EmptyState title="No provider action exists" detail="Policy must create an eligible or approval-gated action before provider state appears." />}</section></div>
    <section className="section-panel"><SectionHeader title="Digital Twin: strategy comparison" detail="Deterministic heuristic comparison. Scores are not probabilities." action={<div className="simulation-controls"><label>Seed<input value={seed} onChange={(event) => setSeed(event.target.value)} /></label><button className="button button-secondary" onClick={onRunSimulation} disabled={simulationLoading}>{simulationLoading ? "Running..." : "Run simulation"}</button></div>} /><div className="simulation-callout"><div><span className="field-label">Simulation outcome</span><strong>{formatLabel(simulation.outcome)}</strong></div><div><span className="field-label">Simulated amount</span><strong>{simulation.recoveredAmountPaise ? formatAmount(simulation.recoveredAmountPaise, item.currency) : "—"}</strong></div><div><span className="field-label">Selected strategy</span><strong>{formatLabel(simulation.selectedAction)}</strong></div></div><div className="desktop-table-wrap"><table className="data-table simulation-table"><thead><tr><th>Strategy</th><th>Simulation Score</th><th>Contact Pressure</th><th>Delay</th><th>Heuristic note</th></tr></thead><tbody>{simulation.strategies.map((strategy) => <tr key={strategy.action} className={strategy.action === simulation.selectedAction ? "selected-simulation-row" : ""}><td><strong>{formatLabel(strategy.action)}</strong>{strategy.action === simulation.selectedAction && <small>Selected</small>}</td><td><strong>{strategy.score}</strong><div className="score-bar"><span style={{ width: `${strategy.score}%` }} /></div></td><td>{strategy.contactPressure}</td><td>{strategy.delay}</td><td>{strategy.rationale}</td></tr>)}</tbody></table></div><div className="simulation-notes">{simulation.notes.map((note) => <span key={note}>{note}</span>)}</div></section>
    <section className="section-panel"><SectionHeader title="Counterfactual explanation" detail="Built from stored decision evidence, policy results, and supported strategy alternatives." /><div className="counterfactual-selected"><span className="field-label">Selected</span><strong>{counterfactual.selected}</strong><p>{counterfactual.whySelected}</p></div><div className="counterfactual-grid">{counterfactual.alternatives.map((alternative) => <div className="counterfactual-item" key={alternative.action}><strong>Why not {formatLabel(alternative.action)}?</strong><p>{alternative.explanation}</p></div>)}</div></section>
    <section className="section-panel"><SectionHeader title="Audit timeline" detail="Readable projection of persisted AuditEvent records." /><AuditTimeline activities={detail.auditTimeline} /></section>
  </div>;
}

function AuditTimeline({ activities }: { activities: ConsoleSnapshot["recentActivity"] }) {
  if (activities.length === 0) return <EmptyState title="No audit events recorded" />;
  return <div className="audit-timeline">{[...activities].reverse().map((activity) => <div className="audit-event" key={activity.id}><div className="audit-line"><span className="activity-dot" /></div><div className="audit-content"><time>{formatDate(activity.createdAt)}</time><strong>{eventLabel(activity.eventType)}</strong><span>{activity.message || activity.caseLabel || "System event"}</span>{Object.keys(activity.metadata).length > 0 && <small>{Object.entries(activity.metadata).map(([key, value]) => `${formatLabel(key)}: ${Array.isArray(value) ? value.join(", ") : String(value)}`).join(" / ")}</small>}</div></div>)}</div>;
}

function ApprovalsView({ approvals, onChanged }: { approvals: ConsoleApproval[]; onChanged: () => Promise<void> }) {
  const [processing, setProcessing] = useState<string | null>(null);
  const [modifiedAction, setModifiedAction] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice>(null);
  const requestApproval = async (approval: ConsoleApproval) => {
    setProcessing(approval.id); setNotice(null);
    try {
      const response = await fetch(`/api/recovery-actions/${approval.actionId}/approval`, { method: "POST" });
      if (!response.ok) throw new Error("The approval request could not be opened.");
      await onChanged(); setNotice({ tone: "success", message: "Approval request opened." });
    } catch (error) { setNotice({ tone: "error", message: error instanceof Error ? error.message : "Approval request failed." }); } finally { setProcessing(null); }
  };
  const decide = async (approval: ConsoleApproval, decision: "APPROVE" | "MODIFY" | "REJECT") => {
    setProcessing(approval.id); setNotice(null);
    try {
      const response = await fetch(`/api/approvals/${approval.id}/decision`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, decidedBy: "merchant-console", modifiedActionType: decision === "MODIFY" ? modifiedAction[approval.id] || "DEFER_RETRY" : undefined }) });
      if (!response.ok) throw new Error("The approval decision was not accepted by the backend.");
      await onChanged(); setNotice({ tone: "success", message: decision === "APPROVE" ? "Approval recorded." : decision === "MODIFY" ? "Modified action recorded." : "Approval rejected." });
    } catch (error) { setNotice({ tone: "error", message: error instanceof Error ? error.message : "Approval update failed." }); } finally { setProcessing(null); }
  };
  const pending = approvals.filter((item) => item.status === "PENDING");
  const notRequested = approvals.filter((item) => item.status === "NOT_REQUESTED");
  return <div className="page-content"><SectionHeader eyebrow="Approvals" title="Human approval queue" detail="The backend remains authoritative for policy rechecks, compare-and-set state, and execution eligibility." />{notice && <div className={`inline-notice notice-${notice.tone}`}>{notice.message}</div>}{approvals.length === 0 ? <section className="section-panel"><EmptyState title="No approval requests" detail="Cases requiring human review will appear here after policy evaluation." /></section> : <section className="section-panel"><div className="queue-summary"><MetricCard label="Pending" value={String(pending.length)} detail="Awaiting a human decision" tone={pending.length ? "warning" : "neutral"} /><MetricCard label="Needs request" value={String(notRequested.length)} detail="Approval has not been opened" tone={notRequested.length ? "warning" : "neutral"} /><MetricCard label="Processed" value={String(approvals.length - pending.length - notRequested.length)} detail="Already resolved" /></div><div className="approval-list">{approvals.map((approval) => <div className="approval-row" key={approval.id}><div className="approval-main"><div className="approval-title"><button className="link-button" onClick={() => window.dispatchEvent(new CustomEvent("open-case", { detail: approval.caseId }))}>{approval.externalEventId}</button><StatusBadge value={approval.status} /></div><div className="approval-facts"><span>{formatAmount(approval.amountPaise)}</span><span>{formatLabel(approval.requestedActionType)}</span><span>Model Confidence {approval.decisionConfidence.toFixed(2)}</span><span>Policy {formatLabel(approval.policyOutcome)}</span></div><p>{approval.reason}</p>{approval.policyRuleIds.length > 0 && <small>Triggered rules: {approval.policyRuleIds.join(", ")}</small>}</div><div className="approval-actions">{approval.status === "NOT_REQUESTED" ? <button className="button button-primary" onClick={() => requestApproval(approval)} disabled={processing === approval.id}>{processing === approval.id ? "Processing..." : "Request approval"}</button> : approval.status === "PENDING" ? <><label className="filter-select"><span>Modify to</span><select value={modifiedAction[approval.id] || "DEFER_RETRY"} onChange={(event) => setModifiedAction((current) => ({ ...current, [approval.id]: event.target.value }))}><option value="DEFER_RETRY">Defer retry</option><option value="SIMULATE_REMINDER">Simulate reminder</option><option value="HUMAN_REVIEW">Human review</option><option value="NO_ACTION">No action</option></select></label><div className="approval-button-row"><button className="button button-primary" onClick={() => decide(approval, "APPROVE")} disabled={processing === approval.id}>{processing === approval.id ? "Processing..." : "Approve"}</button><button className="button button-secondary" onClick={() => decide(approval, "MODIFY")} disabled={processing === approval.id}>Modify</button><button className="button button-danger" onClick={() => decide(approval, "REJECT")} disabled={processing === approval.id}>Reject</button></div></> : <span className="processed-label">{approval.status === "APPROVED" || approval.status === "MODIFIED" ? "Already resolved" : "No further action"}</span>}</div></div>)}</div></section>}</div>;
}

function PolicyView({ merchant, onSaved }: { merchant: ConsoleMerchant; onSaved: () => Promise<void> }) {
  const [threshold, setThreshold] = useState(String(merchant.autoActionThresholdPaise / 100));
  const [contactLimit, setContactLimit] = useState(String(merchant.contactLimit));
  const [high, setHigh] = useState(String(merchant.highConfidenceThreshold));
  const [medium, setMedium] = useState(String(merchant.mediumConfidenceThreshold));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  useEffect(() => { setThreshold(String(merchant.autoActionThresholdPaise / 100)); setContactLimit(String(merchant.contactLimit)); setHigh(String(merchant.highConfidenceThreshold)); setMedium(String(merchant.mediumConfidenceThreshold)); }, [merchant]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setNotice(null);
    try {
      const response = await fetch(`/api/merchant/policy?merchantId=${encodeURIComponent(merchant.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ autoActionThresholdPaise: Math.round(Number(threshold) * 100), contactLimit: Number(contactLimit), highConfidenceThreshold: Number(high), mediumConfidenceThreshold: Number(medium) }) });
      if (!response.ok) throw new Error("Policy values were rejected. Check the confidence boundaries.");
      await onSaved(); setNotice({ tone: "success", message: "Merchant policy saved." });
    } catch (error) { setNotice({ tone: "error", message: error instanceof Error ? error.message : "Policy update failed." }); } finally { setSaving(false); }
  };
  return <div className="page-content"><SectionHeader eyebrow="Policy" title="Merchant policy controls" detail="Prototype configuration used by deterministic guardrails." /><section className="policy-banner"><strong>Prototype Merchant Policy</strong><span>These values are for this buildathon prototype and are not official Razorpay policy.</span></section>{notice && <div className={`inline-notice notice-${notice.tone}`}>{notice.message}</div>}<form className="section-panel policy-form" onSubmit={save}><div className="policy-form-grid"><label><span>Auto-action threshold</span><strong>INR</strong><input type="number" min="0" step="1" value={threshold} onChange={(event) => setThreshold(event.target.value)} /><small>Actions above this amount require human approval. Current: {formatAmount(Number(threshold) * 100)}</small></label><label><span>Contact limit</span><input type="number" min="0" max="20" step="1" value={contactLimit} onChange={(event) => setContactLimit(event.target.value)} /><small>Maximum reminder count before suppression.</small></label><label><span>High-confidence threshold</span><input type="number" min="0" max="1" step="0.01" value={high} onChange={(event) => setHigh(event.target.value)} /><small>Prototype confidence boundary for autonomous eligibility.</small></label><label><span>Medium-confidence threshold</span><input type="number" min="0" max="1" step="0.01" value={medium} onChange={(event) => setMedium(event.target.value)} /><small>Below this boundary, context should remain conservative.</small></label></div><div className="policy-form-footer"><span>Merchant: {merchant.name}</span><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving..." : "Save policy"}</button></div></form></div>;
}

function PlaceholderView({ title, detail }: { title: string; detail: string }) {
  return <div className="page-content"><SectionHeader eyebrow="Reserved" title={title} detail={detail} /><section className="section-panel placeholder-panel"><span className="placeholder-mark">M7</span><h3>Not part of M6</h3><p>This navigation entry is intentionally reserved for the evaluation and Safety Lab milestone. M6 keeps the console honest and focused on case operations.</p></section></div>;
}

export default function ConsoleShell({ initialSnapshot }: { initialSnapshot: ConsoleSnapshot | null }) {
  const [snapshot, setSnapshot] = useState<ConsoleSnapshot | null>(initialSnapshot);
  const [view, setView] = useState<View>("overview");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConsoleCaseDetail | null>(null);
  const [loading, setLoading] = useState(!initialSnapshot);
  const [detailLoading, setDetailLoading] = useState(false);
  const [simulationLoading, setSimulationLoading] = useState(false);
  const [seed, setSeed] = useState("m6-default");
  const [error, setError] = useState<string | null>(null);
  const [evaluationRuns, setEvaluationRuns] = useState<EvaluationRunView[]>([]);
  const [evaluationIntegrity, setEvaluationIntegrity] = useState<EvaluationDatasetIntegrity | null>(null);
  const [evaluationDetail, setEvaluationDetail] = useState<{ run: EvaluationRunView; results: EvaluationCaseResultView[] } | null>(null);
  const [evaluationLoading, setEvaluationLoading] = useState(false);

  const loadSnapshot = async () => {
    setLoading(true); setError(null);
    try { const response = await fetch("/api/console?merchantId=demo-merchant", { cache: "no-store" }); if (!response.ok) throw new Error("Console data is unavailable."); setSnapshot(await response.json() as ConsoleSnapshot); } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Console data is unavailable."); } finally { setLoading(false); }
  };
  const loadDetail = async (caseId: string, simulationSeed = seed) => {
    setDetailLoading(true); setError(null);
    try { const response = await fetch(`/api/cases/${encodeURIComponent(caseId)}/detail?seed=${encodeURIComponent(simulationSeed)}`, { cache: "no-store" }); if (!response.ok) throw new Error("Case detail is unavailable."); setDetail(await response.json() as ConsoleCaseDetail); } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Case detail is unavailable."); } finally { setDetailLoading(false); }
  };
  const loadEvaluations = async () => {
    setEvaluationLoading(true);
    try {
      const response = await fetch("/api/evaluations", { cache: "no-store" });
      if (!response.ok) throw new Error("Evaluation data is unavailable.");
      const data = await response.json() as { runs: EvaluationRunView[]; integrity: EvaluationDatasetIntegrity };
      setEvaluationRuns(data.runs); setEvaluationIntegrity(data.integrity);
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Evaluation data is unavailable."); } finally { setEvaluationLoading(false); }
  };
  const loadEvaluationDetail = async (runId: string) => {
    setEvaluationDetail(null); setEvaluationLoading(true);
    try {
      const response = await fetch(`/api/evaluations/${encodeURIComponent(runId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Evaluation run is unavailable.");
      setEvaluationDetail(await response.json() as { run: EvaluationRunView; results: EvaluationCaseResultView[] });
    } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "Evaluation run is unavailable."); } finally { setEvaluationLoading(false); }
  };
  const openEvaluation = async (runId: string) => {
    setView("evaluation-detail"); window.history.pushState({}, "", `/?view=evaluation-detail&run=${encodeURIComponent(runId)}`); await loadEvaluationDetail(runId);
  };
  useEffect(() => { const params = new URLSearchParams(window.location.search); const requested = params.get("view") as View | null; const id = params.get("case"); const runId = params.get("run"); if (requested && ["overview", "cases", "approvals", "policy", "safety", "evaluations", "evaluation-detail", "case-detail"].includes(requested)) setView(requested); if (id) { setSelectedCaseId(id); setView("case-detail"); void loadDetail(id); } if (requested === "evaluation-detail" && runId) void loadEvaluationDetail(runId); const openCase = (event: Event) => { const custom = event as CustomEvent<string>; if (custom.detail) { setSelectedCaseId(custom.detail); setView("case-detail"); void loadDetail(custom.detail); } }; window.addEventListener("open-case", openCase); return () => window.removeEventListener("open-case", openCase); }, []);
  useEffect(() => { if (["safety", "evaluations", "evaluation-detail"].includes(view)) void loadEvaluations(); }, [view]);
  const navigate = (nextView: Exclude<View, "case-detail" | "evaluation-detail">) => { setView(nextView); setSelectedCaseId(null); setDetail(null); window.history.pushState({}, "", nextView === "overview" ? "/" : `/?view=${nextView}`); };
  const openCase = (caseId: string) => { setSelectedCaseId(caseId); setView("case-detail"); window.history.pushState({}, "", `/?view=case-detail&case=${encodeURIComponent(caseId)}`); void loadDetail(caseId); };
  const refresh = async () => { await loadSnapshot(); if (selectedCaseId) await loadDetail(selectedCaseId); if (view === "evaluation-detail") { const runId = new URLSearchParams(window.location.search).get("run"); if (runId) await loadEvaluationDetail(runId); } else if (["safety", "evaluations"].includes(view)) await loadEvaluations(); };
  const runSimulation = async () => { if (!selectedCaseId) return; setSimulationLoading(true); await loadDetail(selectedCaseId, seed || "m6-default"); setSimulationLoading(false); };

  useEffect(() => { void loadSnapshot(); }, []);
  if (loading && !snapshot) return <div className="app-loading"><div className="loading-mark">RR</div><strong>Loading recovery console...</strong><span>Reading merchant operations data.</span></div>;
  if (!snapshot) return <div className="app-loading"><ErrorState message={error ?? "No console snapshot is available."} onRetry={loadSnapshot} /></div>;
  const currentView = view === "case-detail" ? "cases" : view === "evaluation-detail" ? "evaluations" : view;
  return <div className="console-app"><Sidebar view={currentView} onNavigate={navigate} /><div className="app-main"><ConsoleHeader onRefresh={refresh} refreshing={loading || detailLoading || evaluationLoading} />{error && <div className="global-error"><span>{error}</span><button onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button></div>}{detailLoading && view === "case-detail" ? <div className="detail-loading">Loading case detail...</div> : evaluationLoading && (view === "evaluation-detail" && !evaluationDetail) ? <div className="detail-loading">Loading evaluation evidence...</div> : view === "overview" ? <OverviewView snapshot={snapshot} onNavigate={navigate} onOpenCase={openCase} /> : view === "cases" ? <CasesView cases={snapshot.cases} onOpenCase={openCase} /> : view === "case-detail" && detail ? <CaseDetailView detail={detail} seed={seed} setSeed={setSeed} onRunSimulation={runSimulation} simulationLoading={simulationLoading} onBack={() => navigate("cases")} onOpenApprovals={() => navigate("approvals")} onChanged={refresh} /> : view === "approvals" ? <ApprovalsView approvals={snapshot.approvals} onChanged={refresh} /> : view === "policy" ? <PolicyView merchant={snapshot.merchant} onSaved={refresh} /> : view === "safety" ? <SafetyLabView runs={evaluationRuns} onOpenRun={openEvaluation} /> : view === "evaluations" ? <EvaluationRunsView runs={evaluationRuns} integrity={evaluationIntegrity} onRefresh={loadEvaluations} onOpenRun={openEvaluation} /> : evaluationDetail ? <EvaluationRunDetailView run={evaluationDetail.run} results={evaluationDetail.results} onBack={() => navigate("evaluations")} onOpenCase={openCase} /> : <div className="detail-loading">Loading evaluation evidence...</div>}</div></div>;
}
