import http from "k6/http";
import { check } from "k6";
import { Counter, Trend } from "k6/metrics";
import exec from "k6/execution";

const origin = "http://127.0.0.1:4317";
const api = origin + "/api/v1";
const headers = { Origin: origin, "X-StarkBid-CSRF": "1", "Content-Type": "application/json" };
const bidConflicts = new Counter("bid_concurrency_conflicts");
const accepted = new Counter("committed_bids");
const successfulBid = http.expectedStatuses(201, 409);
const names = ["browse", "detail", "login", "bid", "dashboard"];
const timings = Object.fromEntries(names.map((name) => [name, new Trend(name + "_duration_ms", true)]));
const shared = (vus, iterations, fn) => ({ executor: "shared-iterations", vus, iterations, exec: fn, maxDuration: "20s" });

export const options = {
  scenarios: { browse: shared(4, 40, "browse"), detail: shared(4, 40, "detail"), login: shared(2, 10, "login"),
    bid: shared(6, 30, "bid"), dashboard: shared(2, 12, "dashboard") },
  thresholds: { checks: ["rate==1"], http_req_failed: ["rate==0"], committed_bids: ["count>0"] },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

function signIn(email) {
  return http.post(api + "/user/login", JSON.stringify({ email, password: __ENV.STARKBID_FIXTURE_PASSWORD }), { headers });
}

function verify(response, name, allowed = [200]) {
  timings[name].add(response.timings.duration);
  return check(response, { [name + " returned an expected status"]: (result) => allowed.includes(result.status) });
}

export function setup() {
  if (!/^[a-f0-9]{24}$/.test(__ENV.STARKBID_FIXTURE_LOT) || !__ENV.STARKBID_FIXTURE_PASSWORD) throw new Error("Start with the isolated fixture runner.");
  const getToken = (email) => {
    const response = signIn(email);
    if (response.status !== 200 || !response.cookies.token?.[0]) throw new Error("Fixture login failed");
    return response.cookies.token[0].value;
  };
  return { bidder: getToken("marketplace-bidder@example.test"), admin: getToken("phase5-admin@example.test") };
}

export function browse() {
  verify(http.get(api + "/auctionitem/discovery?limit=12&sort=ending"), "browse");
}
export function detail() {
  verify(http.get(api + "/auctionitem/public/" + __ENV.STARKBID_FIXTURE_LOT + "/snapshot"), "detail");
}
export function login() {
  verify(signIn("marketplace-bidder@example.test"), "login");
}
export function bid(data) {
  const iter = exec.scenario.iterationInTest;
  const idempotencyKey = "916f50ec-4c0b-41e4-8c47-" + String(iter + 1).padStart(12, "0");
  const response = http.post(api + "/bid/place/" + __ENV.STARKBID_FIXTURE_LOT,
    JSON.stringify({ amount: String(1251 + iter) }),
    { headers: { ...headers, Cookie: "token=" + data.bidder, "Idempotency-Key": idempotencyKey }, responseCallback: successfulBid });
  verify(response, "bid", [201, 409]);
  bidConflicts.add(response.status === 409 ? 1 : 0);
  accepted.add(response.status === 201 ? 1 : 0);
}
export function dashboard(data) {
  const day = new Date().toISOString().slice(0, 10);
  verify(http.get(api + "/superadmin/overview?from=" + day + "&to=" + day, { headers: { Cookie: "token=" + data.admin } }), "dashboard");
}
