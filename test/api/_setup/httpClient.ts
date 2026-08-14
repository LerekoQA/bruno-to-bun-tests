import ky from "ky";

export interface RequestContext {
  duration: number;
}

declare global {
  interface Response {
    ctx?: RequestContext;
  }
}

const requestStartTimes = new WeakMap<Request, number>();

const daUrl = process.env.DA_URL;
if (!daUrl) {
  throw new Error("DA_URL environment variable is not set");
}

export const httpClient = ky.create({
  baseUrl: daUrl?.endsWith("/") ? daUrl : `${daUrl}/`,
  throwHttpErrors: false,
  hooks: {
    beforeRequest: [
      ({ request }) => {
        requestStartTimes.set(request, performance.now());
      },
    ],
    afterResponse: [
      ({ request, response }) => {
        const start = requestStartTimes.get(request);
        requestStartTimes.delete(request);

        response.ctx = {
          duration: performance.now() - (start ?? performance.now()),
        };

        return response;
      },
    ],
  },
});
