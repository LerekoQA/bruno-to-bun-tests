// reused frontend approach for password management, in future we can either share the function or
// make an api call to verify before creation
// for now FE does validation on the form directly

export const specialCharacters = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?~]/;
export const upperCaseCharacters = /[A-Z]/;
export const lowerCaseCharacters = /[a-z]/;
export const numberCharacters = /\d/;
export const passwordMinLength = 12;

export const passwordValidationMessage = `Password is not valid. Password must be at least ${passwordMinLength} characters long, contain lower and uppercase letters, number and special character`;

export function validatePassword(password: string) {
  const hasNumber = numberCharacters.test(password);
  const hasSpecial = specialCharacters.test(password);
  const hasUpperCase = upperCaseCharacters.test(password);
  const hasLowerCase = lowerCaseCharacters.test(password);
  const hasLength = password.length > passwordMinLength;

  return {
    valid: hasNumber && hasSpecial && hasUpperCase && hasLowerCase && hasLength,
    hasNumber,
    hasSpecial,
    hasUpperCase,
    hasLowerCase,
    hasLength,
  };
}

// Replaces the password in a URL with a placeholder if it exists
export function sanitizeUrl(url: string) {
  const urlObj = new URL(url);
  if (urlObj.password) {
    urlObj.password = "****";
    const sanitized = urlObj.toString();
    // Remove trailing slash if it was not present in the original URL
    return sanitized.endsWith("/") && !url.endsWith("/") ? sanitized.slice(0, -1) : sanitized;
  }
  return url;
}
