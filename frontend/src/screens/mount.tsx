// Loaded only when a React screen is first opened, so React is not part of the first page load.
import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { AnswerBankFileBadges, AnswerBankList, AnswerBankTabs } from "./AnswerBank";
import { Billing, type BillingHost } from "./Billing";
import { Clarifications } from "./Clarifications";
import { Deep, DeepPrompt } from "./Deep";
import { AbCatPicker, BidClarAnswers, BidCompanyAsk, BidCompanyFiles, BidPreviewCallouts, BidPreviewPage, EnrichFiles, FinalExportBanner, GanttPanel, MethStudio, TasksList } from "./BidExtras";
import { BidPlan, BidPlanItems, BidPlanTop, BptDelegate } from "./BidPlan";
import { BidResult } from "./BidResult";
import { BidFiles, BidUserDocs, BrandKitCard, PastPanel, Readiness, WillUse } from "./BidSetup";
import { BidState } from "./BidState";
import { BidTodos } from "./BidTodos";
import { CompanyLookupResults, CompanyProfiles } from "./CompanyProfiles";
import { Connections } from "./Connections";
import { CreditHistory } from "./CreditHistory";
import { AddDocButton, DocChips, DocPreview, DocsState, UploadZone, UserDocs, WinningBids } from "./Documents";
import { FundingChips, FundingDetail, FundingEmpty, FundingList, FundingPager } from "./Funding";
import { FundingAi } from "./FundingAi";
import { CampaignsPane, ConnChips, GrowthToast, PerformancePane, SignalsPane } from "./Growth";
import { BuilderPane } from "./GrowthBuilder";
import { CallsPane, InboxPane, ServicesCpv, ServicesList, SocialPane } from "./GrowthChannels";
import { EoHistory, EoParts, EoStatus } from "./EmailOutreach";
import { insideForeign } from "./foreign";
import { GrantsBoard } from "./GrantsBoard";
import { PricingPacks, PricingPlans } from "./PricingPage";
import { RadarHeader, RadarPanel, RadarResults, RadarState, Suggestions, VerifyNote } from "./BuyerRadar";
import { Dashboard, Drawer, ErrorCard, OrgResults, Settings, Watchlist } from "./BuyerPages";
import { BadNote, DeleteEngagement, EngagementDetail, EngagementList, NewEngagement } from "./BuyerEngagement";
import { HistoryEmpty, HistoryList, HistoryState, RecentViews } from "./History";
import { BuyerFeed, BuyerRadar, SupplierList, WatchButton } from "./Intelligence";
import { BuyerHiddenNote, BuyerState, SupplierGroup, SupplierHints, SupplierPager, SupplierState } from "./IntelStates";
import { BdPlaybook, SubInvite, SubInviteNote, SupplierSummary } from "./IntelWindows";
import { BuyerHistory, BuyerOpps, BuyerRenewals, BuyerSectors, BuyerTopSuppliers, GrantsSlot, SupplierPanel } from "./IntelProfiles";
import { KeyPeople } from "./KeyPeople";
import { MessageCenter } from "./MessageCenter";
import { PipelineBoard } from "./PipelineBoard";
import { PlanningDetail, PlanningList } from "./Planning";
import { PolicyLib } from "./PolicyLib";
import { PlanningCount, PlanningEmpty, PlanningMessage, PlanningStats } from "./PlanningFrame";
import { AdminUsers, BidLabel, BidPrices, BusyIcon, ExpandIcon, FileChips, GettingStarted, LangFlag, NoticeBanner, PillCount, PipelineExpandIcon, PipelineUndo, ProfileSaveLabel, SummaryStale, TourText, WsAsk, WsFacts, WsKpis } from "./Labels";
import { LocationNote, PinBox } from "./LocationNote";
import { ProfileCountries } from "./Profile";
import { SearchCards, SearchDups, SearchPager, SearchRows } from "./Search";
import { HiddenHint, ResultsTotal, SearchLine, SearchWait, TableCols, TableHead } from "./SearchFrame";
import { PortalSummary, RmCountryPills, RmCountyChips, RmCountyOptions, RmCountyTabs, RmPortalPills, SavedSearches, SearchChips } from "./SearchFilters";
import { Summary, SummaryPrompt } from "./Summary";
import { TenderDetails } from "./TenderDetails";
import { TopbarValue } from "./Topbar";
import { AnalyseFailure, DocStatus, WsError, WsLoading, WsPlaceholder } from "./WsStates";
import { ScoringCard } from "./Scoring";
import { WsBar } from "./WsBar";
import { DocAlerts, DocDates } from "./DocDates";
import { DialogText, PromptCard } from "./Dialogs";
import { Recipients } from "./Recipients";
import { TeamAsk, TeamComments, TeamFrame, TeamIntegrations, TeamInvite, TeamMembers, TeamNote, TeamPipeline, TeamStart, TeamTabs, TeamTasks } from "./Team";
import { TeamActivity, TeamForm, TeamInviteBar, TeamRoleMembers, TeamRoles } from "./TeamRoles";

const roots = new WeakMap<Element, Root>();
const watched = new WeakMap<Element, MutationObserver>();
const dirty = new WeakSet<Element>();

function rootFor(el: Element): Root {
  let r = roots.get(el);
  if (!r) { el.textContent = ""; r = createRoot(el); roots.set(el, r); }
  return r;
}

/** Draw Credit history into el; each call loads the list again (the modal is reopened after a top-up) */
export function mountCreditHistory(el: Element): void {
  rootFor(el).render(<CreditHistory key={Date.now()} />);
}

/** Draw the whole Billing & credits body into el; each opening draws it fresh with the account just read */
export function mountBilling(el: Element, host: BillingHost): void {
  rootFor(el).render(<Billing key={Date.now()} host={host} />);
}

/** Draw the Connections window body from connections.js's model, at once (the caller moves focus straight after) */
export function drawConnections(el: Element, model: unknown, view: string | null): void {
  flushSync(() => rootFor(el).render(<Connections m={model as Record<string, unknown>} view={view} />));
  (el as HTMLElement).dataset.react = "connections";
}

let fresh = 0;

/** Screens the old code draws through TFReact.draw(name, el, props): each takes the props its old HTML builder took */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const DRAW: Record<string, (props: any) => ReactElement> = {
  messages: (p) => <MessageCenter {...p} />,
  keyPeople: (p) => <KeyPeople {...p} />,
  // the old code adds its own listeners to these rows after each draw, so each draw makes new rows (as innerHTML did)
  historyList: (p) => <HistoryList key={++fresh} {...p} />,
  recentViews: (p) => <RecentViews key={++fresh} {...p} />,
  historyState: (p) => <HistoryState key={++fresh} {...p} />,
  historyEmpty: (p) => <HistoryEmpty key={++fresh} {...p} />,
  pipelineBoard: (p) => <PipelineBoard key={++fresh} {...p} />,
  cpProfiles: (p) => <CompanyProfiles key={++fresh} {...p} />,
  cpChResults: (p) => <CompanyLookupResults key={++fresh} {...p} />,
  abTabs: (p) => <AnswerBankTabs key={++fresh} {...p} />,
  abList: (p) => <AnswerBankList key={++fresh} {...p} />,
  abFileBadges: (p) => <AnswerBankFileBadges key={++fresh} {...p} />,
  docChips: (p) => <DocChips key={++fresh} {...p} />,
  userDocs: (p) => <UserDocs key={++fresh} {...p} />,
  winningBids: (p) => <WinningBids key={++fresh} {...p} />,
  addDocButton: (p) => <AddDocButton key={++fresh} {...p} />,
  docPreview: (p) => <DocPreview key={++fresh} {...p} />,
  docsState: (p) => <DocsState key={++fresh} {...p} />,
  uploadZone: (p) => <UploadZone key={++fresh} {...p} />,
  profileCountries: (p) => <ProfileCountries key={++fresh} {...p} />,
  teamStart: (p) => <TeamStart key={++fresh} {...p} />,
  teamInvite: (p) => <TeamInvite key={++fresh} {...p} />,
  teamTabs: (p) => <TeamTabs key={++fresh} {...p} />,
  teamPipeline: (p) => <TeamPipeline key={++fresh} {...p} />,
  teamComments: (p) => <TeamComments key={++fresh} {...p} />,
  teamTasks: (p) => <TeamTasks key={++fresh} {...p} />,
  teamMembers: (p) => <TeamMembers key={++fresh} {...p} />,
  teamRoles: (p) => <TeamRoles key={++fresh} {...p} />,
  teamRoleMembers: (p) => <TeamRoleMembers key={++fresh} {...p} />,
  teamActivity: (p) => <TeamActivity key={++fresh} {...p} />,
  teamFrame: (p) => <TeamFrame key={++fresh} {...p} />,
  teamAsk: (p) => <TeamAsk key={++fresh} {...p} />,
  teamNote: (p) => <TeamNote key={++fresh} {...p} />,
  // a new nonce each time the page opens; within one, the copy tick, the calendar menu and the message redraw in place
  teamIntegrations: (p) => <TeamIntegrations key={p.nonce} v={p} />,
  teamInviteBar: () => <TeamInviteBar key={++fresh} />,
  // a new nonce per dialog; within one, Use role / Allow / Remove redraw only the buttons that changed (focus stays)
  teamForm: (p) => <TeamForm key={p.nonce} {...p} />,
  supplierList: (p) => <SupplierList key={++fresh} {...p} />,
  buyerFeed: (p) => <BuyerFeed key={++fresh} {...p} />,
  buyerRadar: (p) => <BuyerRadar key={++fresh} {...p} />,
  supplierPanel: (p) => <SupplierPanel key={++fresh} {...p} />,
  grants: (p) => <GrantsSlot key={++fresh} {...p} />,
  buyerOpps: (p) => <BuyerOpps key={++fresh} {...p} />,
  buyerTopSuppliers: (p) => <BuyerTopSuppliers key={++fresh} {...p} />,
  buyerSectors: (p) => <BuyerSectors key={++fresh} {...p} />,
  buyerRenewals: (p) => <BuyerRenewals key={++fresh} {...p} />,
  buyerHistory: (p) => <BuyerHistory key={++fresh} {...p} />,
  supplierState: (p) => <SupplierState key={++fresh} {...p} />,
  supplierHints: (p) => <SupplierHints key={++fresh} {...p} />,
  supplierGroup: (p) => <SupplierGroup key={++fresh} {...p} />,
  supplierPager: (p) => <SupplierPager key={++fresh} m={p} />,
  buyerState: (p) => <BuyerState key={++fresh} {...p} />,
  buyerHiddenNote: (p) => <BuyerHiddenNote key={++fresh} {...p} />,
  watchButton: (p) => <WatchButton key={++fresh} {...p} />,
  // a new nonce when the invite window opens; within one, ticking a row or changing the tab redraws only what changed
  subInvite: (p) => <SubInvite key={p.nonce} m={p.m} />,
  subInviteNote: (p) => <SubInviteNote key={++fresh} {...p} />,
  supplierSummary: (p) => <SupplierSummary key={++fresh} {...p} />,
  bdPlaybook: (p) => <BdPlaybook key={++fresh} {...p} />,
  // no fresh key: choosing a lead, or tracking it, redraws only what changed, so the focused button keeps its focus
  planningList: (p) => <PlanningList {...p} />,
  planningDetail: (p) => <PlanningDetail {...p} />,
  planningMessage: (p) => <PlanningMessage key={++fresh} {...p} />,
  planningCount: (p) => <PlanningCount {...p} />,
  planningStats: (p) => <PlanningStats {...p} />,
  planningEmpty: (p) => <PlanningEmpty key={++fresh} {...p} />,
  // a fresh key: each write changes the line, as innerHTML did, so location-pin.js (which watches it) sees every choice
  locationNote: (p) => <LocationNote key={++fresh} {...p} />,
  pinBox: (p) => <PinBox key={++fresh} {...p} />,
  pipelineUndo: (p) => <PipelineUndo key={++fresh} {...p} />,
  bidLabel: (p) => <BidLabel {...p} />,
  pipelineExpandIcon: (p) => <PipelineExpandIcon {...p} />,
  langFlag: (p) => <LangFlag {...p} />,
  gettingStarted: (p) => <GettingStarted key={++fresh} {...p} />,
  tourText: (p) => <TourText {...p} />,
  pillCount: (p) => <PillCount {...p} />,
  summaryStale: (p) => <SummaryStale key={++fresh} {...p} />,
  fileChips: (p) => <FileChips key={++fresh} {...p} />,
  bidPrices: (p) => <BidPrices key={++fresh} {...p} />,
  noticeBanner: (p) => <NoticeBanner {...p} />,
  wsFacts: (p) => <WsFacts {...p} />,
  wsAsk: (p) => <WsAsk {...p} />,
  wsKpis: (p) => <WsKpis {...p} />,
  // no fresh key either: saving a grant redraws only its Save buttons, which keep their focus
  // Pipeline › Grants (GrantsBoard.tsx); no fresh key: a changed stage or reminder redraws only what changed, and the
  // notes box keeps what was typed
  grantsBoard: (p) => <GrantsBoard m={p as any} />,
  pricingPlans: (p) => <PricingPlans m={p} />,
  pricingPacks: (p) => <PricingPacks m={p} />,
  // the category and organisation search boxes get the old code's listeners after each draw: new boxes each time
  bwRadarHeader: (p) => <RadarHeader key={++fresh} m={p} />,
  bwWatchlist: (p) => <Watchlist key={++fresh} m={p} />,
  bwSettings: (p) => <Settings key={++fresh} m={p} />,
  bwOrgResults: (p) => <OrgResults m={p} />,
  bwDashboard: (p) => <Dashboard m={p} />,
  bwDrawer: (p) => <Drawer m={p} />,
  bwError: (p) => <ErrorCard m={p} />,
  bwRadarResults: (p) => <RadarResults m={p} />,
  bwRadarPanel: (p) => <RadarPanel m={p} />,
  bwRadarState: (p) => <RadarState m={p} />,
  bwSuggest: (p) => <Suggestions m={p} />,
  bwVerifyNote: (p) => <VerifyNote m={p} />,
  bwBadNote: (p) => <BadNote m={p} />,
  // Market engagement (BuyerEngagement.tsx): each draw is a fresh one, as the old innerHTML was, so the boxes the page's
  // listeners read start from the model and the old code's class toggles (the custom category box, the supplier-day row) hold
  bwEngList: (p) => <EngagementList key={++fresh} m={p} />,
  bwEngDetail: (p) => <EngagementDetail key={++fresh} m={p} />,
  bwEngNew: (p) => <NewEngagement key={++fresh} m={p} />,
  bwEngDelete: () => <DeleteEngagement key={++fresh} />,
  // the policy templates, certificate guides and starter packs window (PolicyLib.tsx): each new view (a list, a form, a
  // guide) is drawn afresh; within one, busy, an error or a note redraws only what changed, and typed boxes keep their text
  policyLib: (p) => <PolicyLib key={p.nonce} m={p} />,
  // My Profile › Email (Outreach): the status line, the result box and the history (EmailOutreach.tsx); nothing in them
  // takes typing, so React changes only what changed
  eoStatus: (p) => <EoStatus m={p} />,
  eoParts: (p) => <EoParts parts={p.parts} />,
  eoHistory: (p) => <EoHistory m={p} />,
  fundingList: (p) => <FundingList {...p} />,
  fundingDetail: (p) => <FundingDetail {...p} />,
  fundingPager: (p) => <FundingPager key={++fresh} {...p} />,
  fundingChips: (p) => <FundingChips key={++fresh} {...p} />,
  fundingEmpty: (p) => <FundingEmpty key={++fresh} {...p} />,
  // a new nonce draws the AI tools window afresh (a tab, a result, the editor); typing redraws only the progress and sums
  fundingAi: (p) => <FundingAi key={p.nonce} {...p} />,
  // no fresh key: ticking a signal, opening its fit or changing a filter redraws only what changed
  gsSignals: (p) => <SignalsPane {...p} />,
  gsCampaigns: (p) => <CampaignsPane {...p} />,
  gsPerformance: (p) => <PerformancePane {...p} />,
  gsConn: (p) => <ConnChips {...p} />,
  // a campaign is drawn afresh only when another one is opened; within one, only what changed is redrawn
  gsBuilder: (p) => <BuilderPane key={p.kind + ":" + (p.campaignId || "")} {...p} />,
  // no fresh key: the boxes in these panes keep what the user typed while the pane is redrawn after each key (GrowthChannels.tsx)
  gsSocial: (p) => <SocialPane {...p} />,
  gsCalls: (p) => <CallsPane {...p} />,
  gsInbox: (p) => <InboxPane {...p} />,
  gsServicesList: (p) => <ServicesList {...p} />,
  gsServicesCpv: (p) => <ServicesCpv {...p} />,
  // no fresh key: ticking a row, opening a tender or watching it redraws only what changed (rows are keyed by tender)
  searchRows: (p) => <SearchRows {...p} />,
  searchCards: (p) => <SearchCards {...p} />,
  searchPager: (p) => <SearchPager {...p} />,
  searchDups: (p) => <SearchDups {...p} />,
  // no fresh key: the header cells, the "tick all" box and the term chips stay while they are redrawn (a column being
  // dragged is redrawn on each move; the line above the results keeps its sideways scroll)
  searchWait: (p) => <SearchWait {...p} />,
  // drawn on every poll; nothing in it takes typing, so React changes only what changed
  searchLine: (p) => <SearchLine {...p} />,
  topbarValue: (p) => <TopbarValue {...p} />,
  profileSaveLabel: (p) => <ProfileSaveLabel {...p} />,
  busyIcon: (p) => <BusyIcon {...p} />,
  expandIcon: (p) => <ExpandIcon {...p} />,
  // the role boxes start on each person's role: a fresh draw each time
  adminUsers: (p) => <AdminUsers key={++fresh} {...p} />,
  // a new button each time: growth-studio.js adds the action's listener to the button it finds after the draw
  gsToast: (p) => <GrowthToast key={++fresh} {...p} />,
  tableHead: (p) => <TableHead {...p} />,
  tableCols: (p) => <TableCols {...p} />,
  resultsTotal: (p) => <ResultsTotal {...p} />,
  hiddenHint: (p) => <HiddenHint {...p} />,
  // no fresh key: a changed stage or a new fit score redraws only what changed, and the notes box keeps what was typed
  tenderDetails: (p) => <TenderDetails {...p} />,
  // no fresh key: the portal chips keep spinning and the line keeps its scroll; a clicked pill, tab or county box keeps its focus
  portalSummary: (p) => <PortalSummary {...p} />,
  searchChips: (p) => <SearchChips {...p} />,
  savedSearches: (p) => <SavedSearches key={++fresh} {...p} />,
  // the workspace's states: a loading view is drawn again in place on each tick of its timer
  wsLoading: (p) => <WsLoading {...p} />,
  wsError: (p) => <WsError key={++fresh} {...p} />,
  wsPlaceholder: (p) => <WsPlaceholder key={++fresh} {...p} />,
  docStatus: (p) => <DocStatus key={++fresh} {...p} />,
  analyseFailure: (p) => <AnalyseFailure key={++fresh} {...p} />,
  scoringCard: (p) => <ScoringCard key={++fresh} {...p} />,
  wsBar: (p) => <WsBar key={++fresh} {...p} />,
  docAlerts: (p) => <DocAlerts key={++fresh} {...p} />,
  docDates: (p) => <DocDates key={++fresh} {...p} />,
  dialogText: (p) => <DialogText key={++fresh} {...p} />,
  promptCard: (p) => <PromptCard key={++fresh} {...p} />,
  recipients: (p) => <Recipients key={++fresh} {...p} />,
  rmCountryPills: (p) => <RmCountryPills {...p} />,
  rmPortalPills: (p) => <RmPortalPills {...p} />,
  rmCountyChips: (p) => <RmCountyChips {...p} />,
  rmCountyTabs: (p) => <RmCountyTabs {...p} />,
  rmCountyOptions: (p) => <RmCountyOptions {...p} />,
  // each Summary shown is a new box (showSummary), so it is drawn fresh; the scoring card inside is the old code's
  summary: (p) => <Summary {...p} />,
  summaryPrompt: (p) => <SummaryPrompt {...p} />,
  // no fresh key: after each saved edit the result is drawn again from the run, and the cards are keyed by their ref, so an
  // opened card stays open and a box being typed in keeps its text and focus (Clarifications.tsx)
  clarifications: (p) => <Clarifications {...p} />,
  // each prompt is a new box; no fresh key for the result: after each change (a tab, a tick, the briefing, drafted answers,
  // a logged question) it is drawn again from what is known, and boxes being typed in keep their text and focus (Deep.tsx)
  deepPrompt: (p) => <DeepPrompt {...p} />,
  deep: (p) => <Deep {...p} />,
  // Bid response: the generated draft (#bidModalBody, in its own .bid-result-view box), Phase 3 step 9. The old code
  // handles every click and keeps the tab and the ticked checklist rows (_bidUi); the draft texts, the advice cards and
  // the buttons whose words it changes are left to it (BidResult.tsx)
  bidResult: (p) => <BidResult {...p} />,
  bidState: (p) => <BidState {...p} />,
  // the lists inside the Bid response setup steps (BidSetup.tsx)
  bidFiles: (p) => <BidFiles {...p} />,
  bidWillUse: (p) => <WillUse {...p} />,
  bidBrandKit: (p) => <BrandKitCard {...p} />,
  bidUserDocs: (p) => <BidUserDocs {...p} />,
  bidReadiness: (p) => <Readiness {...p} />,
  bidPastPanel: (p) => <PastPanel {...p} />,
  // the internal bid plan: its frame (or reading / error line), the bar with the delegates, the list of sections and
  // items, and the Delegate window. No fresh key: the old code draws again after each tick, note or edit, and boxes being
  // typed in keep their text (BidPlan.tsx)
  bidPlan: (p) => <BidPlan {...p} />,
  bidPlanTop: (p) => <BidPlanTop {...p} />,
  bidPlanItems: (p) => <BidPlanItems {...p} />,
  bptDelegate: (p) => <BptDelegate {...p} />,
  // the "Things to confirm" card's insides; no fresh key, so a box being typed in keeps its text (BidTodos.tsx)
  bidTodos: (p) => <BidTodos {...p} />,
  // the rest of Bid response (BidExtras.tsx): the company question and the category picker are drawn once per opening and
  // the old code adds listeners to their buttons; the preview page leaves a draft's body and its callouts box to the old
  // code; the tasks list is keyed by task; the timeline and methodology panels' buttons are read by page-wide listeners
  bidCompanyAsk: (p) => <BidCompanyAsk {...p} />,
  bidClarAnswers: (p) => <BidClarAnswers {...p} />,
  bidCompanyFiles: (p) => <BidCompanyFiles {...p} />,
  finalExportBanner: (p) => <FinalExportBanner {...p} />,
  bidPreviewPage: (p) => <BidPreviewPage {...p} />,
  bidPreviewCallouts: (p) => <BidPreviewCallouts notes={p} />,
  tasksList: (p) => <TasksList {...p} />,
  abCatPicker: (p) => <AbCatPicker {...p} />,
  enrichFiles: (p) => <EnrichFiles {...p} />,
  ganttPanel: (p) => <GanttPanel {...p} />,
  methStudio: (p) => <MethStudio {...p} />,
};

/** True if tooltips.js made this change (it moves a button's title into data-tip, names an icon-only button, and points
 *  a control at the tip while it shows),
 *  responsive-fixes.js did (it names a control that has none), or the reader did by opening a <details> */
function ignoredChange(r: MutationRecord): boolean {
  const t = r.target as Element;
  if (r.attributeName === "data-tip" || r.attributeName === "data-tip-auto") return true;
  if (r.attributeName === "title") return !t.hasAttribute("title");
  if (r.attributeName === "open" && t.tagName === "DETAILS") return true; // the reader opened or closed a <details>
  // tooltips.js points the control under the pointer at its tip while the tip shows
  if (r.attributeName === "aria-describedby") return r.oldValue === "tfTip" || t.getAttribute("aria-describedby") === "tfTip";
  // tooltips.js names an icon-only button from its tip, responsive-fixes.js any control that has no name
  return r.attributeName === "aria-label" && r.oldValue == null;
}

function isTextareaText(n: Node): boolean {
  return n.nodeName === "TEXTAREA" || (n.nodeType === Node.TEXT_NODE && n.parentNode?.nodeName === "TEXTAREA");
}

/** True if the records change what React drew. Not counted: an attribute on el itself (aria-busy while loading), and
 *  tooltips.js's changes and a <details> opened by hand, which React need not know about (it sets a title again only if
 *  the title itself changes), and an attribute that is back to its old value. */
function changedInside(el: Element, records: MutationRecord[]): boolean {
  // An attribute set and then put back is no change: React does that to a checkbox's name and type while it handles a click.
  const before = new Map<Node, Map<string, string | null>>();
  for (const r of records) {
    if (r.type !== "attributes" || !r.attributeName) continue;
    let m = before.get(r.target);
    if (!m) before.set(r.target, (m = new Map()));
    if (!m.has(r.attributeName)) m.set(r.attributeName, r.oldValue);
  }
  return records.some((r) => {
    if (insideForeign(r.target)) return false; // the old code owns this element's insides (foreign.ts)
    // A textarea's text is only its starting value, which React writes again on each draw (the same text, but a new
    // text node); what the box shows is its value, which neither React nor the old code changes this way.
    if (r.type !== "attributes" && isTextareaText(r.target)) return false;
    if (r.type !== "attributes" || !r.attributeName) return true;
    if (r.target === el || ignoredChange(r)) return false;
    return before.get(r.target)?.get(r.attributeName) !== (r.target as Element).getAttribute(r.attributeName);
  });
}

/** Draw a screen from DRAW into el, at once; false if there is no such screen (the caller draws its own HTML) */
export function draw(name: string, el: Element, props: unknown): boolean {
  const make = DRAW[name];
  if (!make) return false;
  // The old code may have changed el since React last drew it (its own "Loading…" line, a row it added, a button it
  // disabled, its HTML after a failure). React cannot work on nodes it did not leave there, so it then starts again on a
  // clean element, as the old innerHTML did every time.
  let mo = watched.get(el);
  if (mo && (dirty.has(el) || changedInside(el, mo.takeRecords()))) {
    roots.delete(el);
    el.textContent = "";
  }
  flushSync(() => rootFor(el).render(make(props)));
  (el as HTMLElement).dataset.react = name;
  if (!mo) {
    mo = new MutationObserver((records) => { if (changedInside(el, records)) dirty.add(el); });
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
    watched.set(el, mo);
  }
  mo.takeRecords(); // React's own changes
  dirty.delete(el);
  return true;
}
