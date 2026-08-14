import { httpClient } from "./httpClient";

interface LoginResponse {
  access_token?: string;
}

let accessToken: string | null = null;

export async function getAccessToken() {
  if (accessToken) return accessToken;

  const response = await httpClient
    .post("login", {
      json: {
        username: process.env.USERNAME,
        password: process.env.PASSWORD,
      },
    })
    .json<LoginResponse>();

  if (!response.access_token) {
    throw new Error("Login failed");
  }

  accessToken = response.access_token;

  return accessToken;
}
