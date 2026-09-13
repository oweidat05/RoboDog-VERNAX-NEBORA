const RFC3339_TIMESTAMP_PATTERN =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})[Tt](?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?:\.\d+)?(?<offset>[Zz]|[+-]\d{2}:\d{2})$/;

function isValidRfc3339DateTimeParts(timestampMatch) {
  const { year, month, day, hour, minute, second, offset } =
    timestampMatch.groups;
  const numericYear = Number(year);
  const numericMonth = Number(month);
  const numericDay = Number(day);
  const isLeapYear =
    numericYear % 4 === 0 &&
    (numericYear % 100 !== 0 || numericYear % 400 === 0);
  const daysInMonth = [
    31, isLeapYear ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31,
  ];

  if (
    numericMonth < 1 ||
    numericMonth > 12 ||
    numericDay < 1 ||
    numericDay > daysInMonth[numericMonth - 1] ||
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59
  ) {
    return false;
  }

  if (offset.toUpperCase() === "Z") {
    return true;
  }

  const offsetHour = Number(offset.slice(1, 3));
  const offsetMinute = Number(offset.slice(4, 6));
  return offsetHour <= 23 && offsetMinute <= 59;
}

// Requiring a timezone makes parsing independent of the server's local timezone.
// Services apply their own future-time limits and relationships between fields.
export function parseRfc3339Timestamp(value, fieldName) {
  const timestampMatch =
    typeof value === "string" ? RFC3339_TIMESTAMP_PATTERN.exec(value) : null;

  if (!timestampMatch || !isValidRfc3339DateTimeParts(timestampMatch)) {
    const error = new Error(
      `${fieldName} must be an RFC 3339 timestamp with a timezone.`,
    );
    error.status = 400;
    throw error;
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) {
    const error = new Error(`${fieldName} must be a valid date.`);
    error.status = 400;
    throw error;
  }

  return parsedDate;
}
