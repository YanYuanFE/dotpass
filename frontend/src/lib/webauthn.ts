const P256_N_BIGINT = BigInt("0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551");
const P256_N_DIV_2 = P256_N_BIGINT / 2n;

function bufferToHex(buf: ArrayBuffer): `0x${string}` {
  return `0x${Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let hex = "0x";
  bytes.forEach((b) => (hex += b.toString(16).padStart(2, "0")));
  return BigInt(hex);
}

function decodeCBOR(data: Uint8Array): any {
  let offset = 0;
  function read(): any {
    const initial = data[offset++];
    const major = initial >> 5;
    const additional = initial & 0x1f;
    let value: number;
    if (additional < 24) value = additional;
    else if (additional === 24) value = data[offset++];
    else if (additional === 25) { value = (data[offset] << 8) | data[offset + 1]; offset += 2; }
    else if (additional === 26) { value = (data[offset] << 24) | (data[offset + 1] << 16) | (data[offset + 2] << 8) | data[offset + 3]; offset += 4; }
    else throw new Error(`Unsupported CBOR: ${additional}`);
    switch (major) {
      case 0: return value;
      case 1: return -1 - value;
      case 2: { const b = data.slice(offset, offset + value); offset += value; return b; }
      case 3: { const t = new TextDecoder().decode(data.slice(offset, offset + value)); offset += value; return t; }
      case 4: { const a: any[] = []; for (let i = 0; i < value; i++) a.push(read()); return a; }
      case 5: { const m: Record<string | number, any> = {}; for (let i = 0; i < value; i++) { const k = read(); m[k] = read(); } return m; }
      default: throw new Error(`Unsupported CBOR major: ${major}`);
    }
  }
  return read();
}

function parseDERSignature(sig: Uint8Array): { r: bigint; s: bigint } {
  let o = 0;
  if (sig[o++] !== 0x30) throw new Error("Invalid DER");
  o++; // total length
  if (sig[o++] !== 0x02) throw new Error("Invalid DER r");
  const rLen = sig[o++];
  let r = bytesToBigInt(sig.slice(o, o + rLen)); o += rLen;
  if (sig[o++] !== 0x02) throw new Error("Invalid DER s");
  const sLen = sig[o++];
  let s = bytesToBigInt(sig.slice(o, o + sLen));
  if (s > P256_N_DIV_2) s = P256_N_BIGINT - s;
  return { r, s };
}

export interface PasskeyCredential {
  credentialId: string;
  credentialIdRaw: string;
  pubKeyX: bigint;
  pubKeyY: bigint;
}

export interface WebAuthnSignature {
  authenticatorData: `0x${string}`;
  clientDataJSON: string;
  challengeIndex: bigint;
  typeIndex: bigint;
  r: bigint;
  s: bigint;
}

export async function createPasskey(): Promise<PasskeyCredential> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: "DotPass", id: window.location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "DotPass User", displayName: "DotPass User" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
      attestation: "none",
    },
  })) as PublicKeyCredential;
  if (!credential) throw new Error("Passkey creation cancelled");

  const response = credential.response as AuthenticatorAttestationResponse;
  const decoded = decodeCBOR(new Uint8Array(response.attestationObject));
  const authData = decoded.authData as Uint8Array;

  let pos = 37 + 16; // rpIdHash(32) + flags(1) + signCount(4) + aaguid(16)
  const credIdLen = (authData[pos] << 8) | authData[pos + 1];
  pos += 2 + credIdLen;

  const coseKey = decodeCBOR(authData.slice(pos));
  const x = coseKey[-2] as Uint8Array;
  const y = coseKey[-3] as Uint8Array;

  const rawIdBytes = new Uint8Array(credential.rawId);
  const credentialIdRaw = btoa(String.fromCharCode(...rawIdBytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

  return { credentialId: bufferToHex(rawIdBytes.buffer as ArrayBuffer), credentialIdRaw, pubKeyX: bytesToBigInt(x), pubKeyY: bytesToBigInt(y) };
}

/** Discover an existing passkey on this device (no allowCredentials = show all) */
export async function discoverPasskey(): Promise<{ credentialId: string; credentialIdRaw: string }> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      userVerification: "required",
      // Empty allowCredentials → browser shows all discoverable passkeys for this domain
    },
  })) as PublicKeyCredential;
  if (!assertion) throw new Error("Passkey authentication cancelled");

  const rawIdBytes = new Uint8Array(assertion.rawId);
  const credentialId = bufferToHex(rawIdBytes.buffer as ArrayBuffer);
  const credentialIdRaw = btoa(String.fromCharCode(...rawIdBytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");

  return { credentialId, credentialIdRaw };
}

export async function signWithPasskey(credentialIdRaw: string, challenge: Uint8Array): Promise<WebAuthnSignature> {
  const padded = credentialIdRaw + "=".repeat((4 - (credentialIdRaw.length % 4)) % 4);
  const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const credIdBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) credIdBytes[i] = binary.charCodeAt(i);

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ type: "public-key", id: credIdBytes.buffer as ArrayBuffer }],
      userVerification: "required",
    },
  })) as PublicKeyCredential;
  if (!assertion) throw new Error("Passkey signing cancelled");

  const response = assertion.response as AuthenticatorAssertionResponse;
  const authenticatorData = bufferToHex(response.authenticatorData);
  const clientDataJSON = new TextDecoder().decode(response.clientDataJSON);
  const { r, s } = parseDERSignature(new Uint8Array(response.signature));

  const typeIndex = clientDataJSON.indexOf('"type":"webauthn.get"');
  const challengeIndex = clientDataJSON.indexOf('"challenge":"');
  if (typeIndex === -1 || challengeIndex === -1) throw new Error("Invalid clientDataJSON");

  return { authenticatorData, clientDataJSON, challengeIndex: BigInt(challengeIndex), typeIndex: BigInt(typeIndex), r, s };
}
