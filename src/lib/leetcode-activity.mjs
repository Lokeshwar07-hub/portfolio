export const activityColors = [
  "#0e4429",
  "#006d32",
  "#26a641",
  "#39d353",
];

export const zeroActivityColor = "#161b22";

export function normalizeSubmissionCount(value) {
  const count =
    typeof value === "string"
      ? /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : Number.NaN
      : value;

  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export function getActivityColor(value) {
  const count = normalizeSubmissionCount(value);
  if (count === 0) return zeroActivityColor;
  if (count <= 2) return activityColors[0];
  if (count <= 5) return activityColors[1];
  if (count <= 9) return activityColors[2];
  return activityColors[3];
}
