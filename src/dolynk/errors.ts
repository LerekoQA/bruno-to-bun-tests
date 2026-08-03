export const DolynkErrorCodes = {
  TooFrequent: "OPF801005",
} as const;

export type DolynkFailure = {
  status: 400 | 429;
  message: string;
};

/** Maps a Dolynk business-error code to a client-safe response. */
export function mapDolynkFailure(code: string, msg: string): DolynkFailure {
  if (code === DolynkErrorCodes.TooFrequent) {
    return { status: 429, message: "Dolynk is rate-limiting this request — wait a minute and try again" };
  }
  return { status: 400, message: msg };
}
