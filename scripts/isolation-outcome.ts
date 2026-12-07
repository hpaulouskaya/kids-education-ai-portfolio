export type Observation = { kind: "allowed" | "denied" | "network" | "unexpected"; detail: string };
export function isolationStatus(observation: Observation, check: boolean | ((o: Observation) => boolean)): "PASS" | "FAIL" | "INCONCLUSIVE" {
  if (observation.kind === "network") return "INCONCLUSIVE";
  if (observation.kind === "unexpected") return "FAIL";
  return (typeof check === "function" ? check(observation) : check) ? "PASS" : "FAIL";
}