interface LoginResponse {
  access_token?: string;
}

let accessToken: string | null = null;

export async function getAccessToken() {
  if (accessToken) return accessToken;

  const response = await fetch(`${process.env.DA_URL}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      username: process.env.USERNAME,
      password: process.env.PASSWORD,
    }),
  });

  const body = (await response.json()) as LoginResponse;

  if (!body.access_token) {
    throw new Error("Login failed");
  }

  accessToken = body.access_token;
  return accessToken;
}