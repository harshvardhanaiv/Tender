// Scoring card inputs shared by the React test and the check against the old ScoringView.section()
const evil = `<img src=x onerror="alert(1)">'&"`;
const summaryCriteria = [
  { criterion: "Quality", weight: 60, category: "Technical" },
  { criterion: "Methodology", parent: "Quality", weight_in_parent: 50 },
  { criterion: "Mobilisation", parent: "Quality", weight_in_parent: 30 },
  { criterion: "Team", parent: "Quality" },
  { criterion: "Price", weight: 30, category: "Commercial" },
  { criterion: "Social value", weight: 10 },
  { criterion: "Local jobs", parent: "Social value" },
];
const decision = {
  verdict: "Bid with partner", fit_score: 48,
  criteria: [
    { criterion: "Methodology", weight: 30, rating: "strong", evidence: "Two similar contracts" },
    { criterion: "Mobilisation", weight: 18, rating: "partial", evidence: evil },
    { criterion: "Team", weight: 12, rating: "none" },
    { criterion: "Price", weight: 30, rating: "partial" },
    { criterion: "Social value", weight: 10, rating: "none", evidence: "none found" },
  ],
  mandatory: [
    { requirement: "ISO 9001", status: "met" },
    { requirement: "Cyber Essentials", status: "not evidenced", note: evil },
    { requirement: evil, status: "not met" },
  ],
};
const OPTS = [
  { criteria: summaryCriteria, split: "Quality 60 / Price 30 / Social value 10", title: "How bids are scored", emptyNote: "none" },
  { criteria: summaryCriteria, decision, split: "", title: "How bids are scored · " + evil, action: { kind: "note", text: evil } },
  { criteria: [], emptyNote: "No scoring weights were found in this Summary.", action: { kind: "fit", company: evil } },
  { criteria: [], emptyNote: "No scoring weights were found.", action: { kind: "fit", company: "" } },
  { criteria: [{ criterion: "Approach" }, { criterion: "Price" }], title: "Unweighted", unratedNote: evil },
  { criteria: [{ criterion: "Approach", weighting_percent: 70, sub_criteria: ["Methodology (40%)", "Team - 30%", "Risk"] }, { criterion: "Price", weighting: "30%" }] },
  { decision: { verdict: "Bid", criteria: [{ criterion: "Delivery", weight: 50, rating: "strong" }, { criterion: "Price", weight: 50, rating: "strong" }],
    mandatory: [{ requirement: "Insurance", status: "met" }] } },
  { decision: { verdict: "No-bid", criteria: [{ criterion: "Delivery", rating: "none" }], mandatory: [] }, criteria: [{ criterion: "Delivery", weight: 120 }] },
  { criteria: [] },
];
module.exports = { OPTS, evil };
