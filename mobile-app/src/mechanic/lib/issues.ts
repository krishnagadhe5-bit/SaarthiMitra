/** Common truck repair issues for the completion report, grouped for the searchable picker. */
export const REPAIR_ISSUES: { title: string; data: string[] }[] = [
  { title: "Engine and performance", data: ["Engine overheating", "Engine not starting", "Engine misfiring", "Low engine power", "Excessive engine smoke", "Engine oil leakage"] },
  { title: "Cooling system", data: ["Radiator leakage", "Coolant leakage", "Water pump problem", "Cooling fan not working"] },
  { title: "Tyres and wheels", data: ["Tyre puncture", "Tyre burst", "Wheel alignment issue", "Wheel bearing problem"] },
  { title: "Brakes", data: ["Brake failure", "Brake pad worn out", "Air brake problem", "Brake fluid leakage"] },
  { title: "Electrical", data: ["Battery not charging", "Battery failure", "Starter motor problem", "Alternator problem", "Headlight or wiring issue"] },
  { title: "Transmission and clutch", data: ["Clutch slipping", "Gear shifting problem", "Transmission oil leakage"] },
  { title: "Suspension and steering", data: ["Suspension damage", "Steering problem", "Shock absorber issue"] },
  { title: "Fuel system", data: ["Fuel leakage", "Fuel injector problem", "Fuel pump failure"] },
  { title: "Other", data: ["General servicing", "Other mechanical issue"] },
];

export const OTHER_ISSUE = "Other mechanical issue";

/** Case-insensitive match on the issue name; typing a category name ("brake") shows that whole group. */
export function filterIssues(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return REPAIR_ISSUES;
  return REPAIR_ISSUES
    .map((g) => ({ title: g.title, data: g.title.toLowerCase().includes(q) ? g.data : g.data.filter((i) => i.toLowerCase().includes(q)) }))
    .filter((g) => g.data.length > 0);
}
