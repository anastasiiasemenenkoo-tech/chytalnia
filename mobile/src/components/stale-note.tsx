import { StyleSheet, Text } from "react-native";

import { C } from "@/lib/theme";

/**
 * Said whenever the screen is showing something the server did not just
 * confirm.
 *
 * An app that quietly serves yesterday's shelf is worse than one that
 * admits it has no signal: the reader ticks off pages against numbers that
 * are not there any more. This is one line, and it is the difference.
 */
export function StaleNote({ at }: { at: Date }) {
  return (
    <Text style={styles.note}>{`Збережено ${when(at)} · немає зв'язку`}</Text>
  );
}

function when(at: Date): string {
  const minutes = Math.floor((Date.now() - at.getTime()) / 60000);
  if (minutes < 1) return "щойно";
  if (minutes < 60) return `${minutes} хв тому`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} год тому`;

  const days = Math.floor(hours / 24);
  if (days === 1) return "учора";
  return `${days} дн тому`;
}

const styles = StyleSheet.create({
  note: {
    fontSize: 12,
    color: C.hint,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
});
