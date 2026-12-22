import { Alert } from "react-native";

/** Asks before accepting a request: one stray tap must not send a mechanic out or tell a driver help is coming. */
export function confirmAccept(onYes: () => void) {
  Alert.alert(
    "Accept this request?",
    "The driver will be told that you are coming. If you cannot go after all, tap \"I can't take this job\" on the job screen before you reach them.",
    [
      { text: "Cancel", style: "cancel" },
      { text: "Accept", onPress: onYes },
    ],
  );
}
