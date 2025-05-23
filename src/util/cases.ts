import { camelCase, snakeCase } from "es-toolkit/string";

/**
 * Converts object keys between camelCase and snake_case formats.
 * @param obj - The object to transform
 * @param toCamelCase - When true, converts from snake_case to camelCase; when false, converts from camelCase to snake_case
 * @returns The transformed object with converted keys
 */
export const convertCase = (obj: unknown, toCamelCase = true): unknown => {
  // Non-objects pass through untransformed
  if (!obj || typeof obj !== "object") {
    return obj;
  }

  // Arrays could contain objects, so convert each element separately
  if (Array.isArray(obj)) {
    return obj.map(item => convertCase(item, toCamelCase));
  }

  const newObj: Record<string, unknown> = {};
  // Assume the incoming object is of type Record
  const objAsRecord = obj as Record<string, unknown>;
  for (const key in obj) {
    const newKey = toCamelCase ? camelCase(key) : snakeCase(key);
    const value = objAsRecord[key];

    if (value && typeof value === "object") {
      newObj[newKey] = convertCase(value, toCamelCase);
    } else {
      newObj[newKey] = value;
    }
  }
  return newObj;
};
