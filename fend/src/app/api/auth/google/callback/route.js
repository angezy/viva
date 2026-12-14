import { proxyGoogleRequest } from "../proxy";

export async function GET(request) {
  return proxyGoogleRequest(request, true);
}
