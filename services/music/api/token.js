import { createRemoteJWKSet } from "jose";
import { issuer, issue } from "../music.js";

const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));

const handler = {
  fetch(request) {
    return issue(request, keys, process.env);
  },
};

export default handler;
