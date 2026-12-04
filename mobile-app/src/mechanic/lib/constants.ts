import type { SkillId } from "../types";

export const LANGUAGES = ["Hindi", "English", "Punjabi", "Marathi", "Gujarati", "Tamil", "Telugu", "Kannada", "Bengali", "Malayalam", "Odia", "Urdu"];
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const VEHICLE_TYPES = ["Heavy trucks", "Light commercial vehicles", "Trailers", "Tankers", "Tippers / dumpers", "Buses"];
export const ID_TYPES = ["Aadhaar card", "Driving licence", "Voter ID", "PAN card", "Passport"];
export const STATES = ["Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Odisha", "Punjab", "Rajasthan", "Tamil Nadu", "Telangana", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Other"];

export const SKILLS: { id: SkillId; label: string; desc: string }[] = [
  { id: "engine", label: "Engine Repair", desc: "Overhaul, overheating, oil leaks, starting trouble" },
  { id: "tyre", label: "Tyre Repair and Replacement", desc: "Puncture repair, tyre change, wheel alignment" },
  { id: "brake", label: "Brake System Repair", desc: "Air brakes, drums, pads, brake fluid, ABS" },
  { id: "electrical", label: "Electrical and Battery Issues", desc: "Battery, alternator, starter motor, wiring, lights" },
  { id: "clutch", label: "Clutch and Transmission", desc: "Clutch plate, gearbox, propeller shaft, differential" },
  { id: "suspension", label: "Suspension and Steering", desc: "Leaf springs, shock absorbers, steering box, king pins" },
  { id: "cooling", label: "Radiator and Cooling System", desc: "Radiator leaks, coolant, water pump, fan belt" },
  { id: "fuel", label: "Fuel System", desc: "Injectors, fuel pump, filters, air in fuel line" },
  { id: "general", label: "General Truck Maintenance", desc: "Servicing, greasing, oil change, inspection" },
  { id: "other", label: "Other Mechanical Problems", desc: "Any other fault not listed above" },
];

export const ONBOARDING_STEPS = ["Personal", "Garage", "Skills", "Availability", "Verification", "Review"];
