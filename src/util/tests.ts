export const isWhitelistedTestEmail = (email: string) => /^automation.*@deepalert\.(ai|co\.uk)$/i.test(email);
