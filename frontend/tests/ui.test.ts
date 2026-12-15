import { it, expect, vi, afterEach } from "vitest";
import en from "../messages/en.json";
import mr from "../messages/mr.json";
import {
  api,
  getApiActivity,
  subscribeApiActivity,
} from "../src/lib";
afterEach(() => vi.unstubAllGlobals());
it("provides Marathi for the entire English workflow", () => {
  expect(Object.keys(mr).sort()).toEqual(Object.keys(en).sort());
  expect(mr.APPROVED).toBe("मंजूर");
  expect(mr.notice).toContain("अधिकाऱ्याचा");
});
it("keeps filter query and attaches CSRF header", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ rows: [] }));
  vi.stubGlobal("fetch", mock);
  await expect(api("applications?village=Kaneri")).resolves.toEqual({
    rows: [],
  });
  expect(mock).toHaveBeenCalledWith(
    "/api/v1/applications?village=Kaneri",
    expect.objectContaining({
      headers: expect.objectContaining({ "x-ks": "1" }),
    }),
  );
});
it.each([
  [409, "stale"],
  [503, "offline"],
  [422, "error"],
])("handles %i without exposing server response", async (status, message) => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("internal", { status })),
  );
  await expect(api("applications/KS-1001", {})).rejects.toThrow(message);
});
it("tracks in-flight API requests and resets on completion or failure", async () => {
  let resolveFetch: (value: Response) => void = () => { };
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    ),
  );
  const seen: number[] = [];
  const unsubscribe = subscribeApiActivity(() => seen.push(getApiActivity()));
  const pending = api("applications");
  expect(getApiActivity()).toBe(1);
  resolveFetch(new Response("down", { status: 503 }));
  await expect(pending).rejects.toThrow("offline");
  unsubscribe();
  expect(getApiActivity()).toBe(0);
  expect(seen).toEqual([1, 0]);
});
