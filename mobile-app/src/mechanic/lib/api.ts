/**
 * The mechanic app's ONLY data layer. Screens talk to this file and nothing else.
 *
 *  - Local mode (default): lib/api.local.ts keeps everything on this phone, with labelled demo data.
 *  - Connected (EXPO_PUBLIC_LOCAL_MODE=false): lib/api.remote.ts calls the SaarthiMitra backend.
 */
import { LOCAL_MODE } from "../config";
import * as local from "./api.local";
import * as remote from "./api.remote";

export type { CompletionInput, RequestFeed } from "./api.local";
// Pure helpers, the same in both modes.
export { chargeTotals, emptyAvailability, emptyDocuments, emptyGarage, emptyPersonal, emptySkills } from "./api.local";

const impl: Pick<typeof local, keyof typeof remote> = LOCAL_MODE ? local : remote;

export const sendEmailCode = impl.sendEmailCode;
export const resendEmailCode = impl.resendEmailCode;
export const verifyEmailCode = impl.verifyEmailCode;
export const isEmailVerified = impl.isEmailVerified;
export const registerMechanic = impl.registerMechanic;
export const login = impl.login;
export const logout = impl.logout;
export const getMe = impl.getMe;
export const updateMe = impl.updateMe;
export const setAvailable = impl.setAvailable;
export const submitForVerification = impl.submitForVerification;
export const demoSetStatus = impl.demoSetStatus;
export const listOpenRequests = impl.listOpenRequests;
export const getRequest = impl.getRequest;
export const acceptRequest = impl.acceptRequest;
export const listJobs = impl.listJobs;
export const getJob = impl.getJob;
export const updateJobStatus = impl.updateJobStatus;
export const advanceTrip = impl.advanceTrip;
export const reportJobPosition = impl.reportJobPosition;
export const reportPosition = impl.reportPosition;
export const setNeededParts = impl.setNeededParts;
export const releaseJob = impl.releaseJob;
export const deleteAccount = impl.deleteAccount;
export const completeJob = impl.completeJob;
export const demoDriverPays = impl.demoDriverPays;
export const ensureInvoice = impl.ensureInvoice;
export const listNotices = impl.listNotices;
export const markNoticesRead = impl.markNoticesRead;
export const registerPush = impl.registerPush;
export const unregisterPush = impl.unregisterPush;
export const searchShops = impl.searchShops;
