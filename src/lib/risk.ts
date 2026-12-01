import type { Risk } from "../bindings/Risk";
import type { Tone } from "./tone";

export const RISK: Record<Risk, string> = {
  safe: "Safe",
  lowRisk: "Low risk",
  mediumRisk: "Medium risk",
  highRisk: "High risk",
  protected: "Protected",
};

/** How strongly a risk level is marked. */
export const RISK_TONE: Record<Risk, Tone> = {
  safe: "accent",
  lowRisk: "neutral",
  mediumRisk: "warn",
  highRisk: "danger",
  protected: "neutral",
};
