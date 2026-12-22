import type { Mechanic } from "../types";

export const isMobile = (v: string) => /^[6-9]\d{9}$/.test(v.trim());
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
export const isPin = (v: string) => /^[1-9]\d{5}$/.test(v.trim());

/** A UPI ID is name@handle (same rule as the server). Empty is allowed: it is optional. */
export const isUpi = (v: string) => !v.trim() || /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/.test(v.trim());

export type Errors = Record<string, string>;

export function validatePersonal(p: Mechanic["personal"]): Errors {
  const e: Errors = {};
  if (p.fullName.trim().length < 3) e.fullName = "Enter your full name";
  if (!p.photo) e.photo = "Please add a clear photo of your face";
  if (!isMobile(p.mobile)) e.mobile = "Enter a valid 10-digit mobile number";
  if (!isEmail(p.email)) e.email = p.email.trim() ? "This email address does not look right" : "Enter your email address";
  if (!p.language) e.language = "Choose your preferred language";
  if (p.experienceYears && (isNaN(Number(p.experienceYears)) || Number(p.experienceYears) < 0 || Number(p.experienceYears) > 60))
    e.experienceYears = "Enter years between 0 and 60";
  if (p.bio.length > 300) e.bio = "Keep it under 300 characters";
  return e;
}

export function validateGarage(g: Mechanic["garage"]): Errors {
  const e: Errors = {};
  if (g.type === "independent") {
    // roadside mechanics without a garage only need a base area and contact
    if (!g.city.trim()) e.city = "Enter the city you mainly work in";
    if (!g.state) e.state = "Choose a state";
    if (!isMobile(g.phone)) e.phone = "Enter a valid 10-digit contact number";
    return e;
  }
  if (g.name.trim().length < 2) e.name = "Enter the garage name";
  if (g.address.trim().length < 5) e.address = "Enter the garage address";
  if (!g.city.trim()) e.city = "Enter the city";
  if (!g.district.trim()) e.district = "Enter the district";
  if (!g.state) e.state = "Choose a state";
  if (!isPin(g.pin)) e.pin = "Enter a valid 6-digit PIN code";
  if (!g.location) e.location = "Set the garage location using GPS or by tapping the map";
  if (g.photos.length < 1) e.photos = "Add at least one garage photo";
  if (!isMobile(g.phone)) e.phone = "Enter a valid 10-digit contact number";
  if (g.staffCount && (!/^\d+$/.test(g.staffCount) || Number(g.staffCount) > 500)) e.staffCount = "Enter a whole number";
  return e;
}

export function validateSkills(s: Mechanic["skills"]): Errors {
  const e: Errors = {};
  if (s.selected.length === 0) e.selected = "Choose at least one type of work";
  if (s.vehicleTypes.length === 0) e.vehicleTypes = "Choose at least one vehicle type";
  return e;
}

export function validateAvailability(a: Mechanic["availability"]): Errors {
  const e: Errors = {};
  if (!a.emergency247) {
    if (a.days.length === 0) e.days = "Choose at least one working day";
    if (!a.from || !a.to) e.hours = "Set your working hours";
    // A closing time before the opening time is a night shift (e.g. 20:00 to 06:00 the next morning).
    else if (a.from === a.to) e.hours = "Opening and closing time cannot be the same. Choose 24/7 if you work round the clock";
  }
  if (a.serviceAreas.trim().length < 2) e.serviceAreas = "Tell us where you can work (cities, highways, areas)";
  if (!(a.maxDistanceKm >= 1 && a.maxDistanceKm <= 200)) e.maxDistanceKm = "Choose a distance from 1 to 200 km";
  return e;
}

export function validateDocuments(d: Mechanic["documents"]): Errors {
  const e: Errors = {};
  if (!d.idType) e.idType = "Choose the type of ID";
  if (!d.idProof) e.idProof = "Upload a clear photo or PDF of your ID";
  return e;
}

/** Returns the numbers of onboarding steps whose data is still invalid. */
export function validateAll(m: Pick<Mechanic, "personal" | "garage" | "skills" | "availability" | "documents">): number[] {
  const failing: number[] = [];
  if (Object.keys(validatePersonal(m.personal)).length) failing.push(1);
  if (Object.keys(validateGarage(m.garage)).length) failing.push(2);
  if (Object.keys(validateSkills(m.skills)).length) failing.push(3);
  if (Object.keys(validateAvailability(m.availability)).length) failing.push(4);
  if (Object.keys(validateDocuments(m.documents)).length) failing.push(5);
  return failing;
}

/** Travel-range choices (km) offered at sign-up and on the dashboard. */
export const DISTANCES = [10, 20, 30, 50, 75, 100, 150, 200];
