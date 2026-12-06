// No TEST transfer may be activated by environment variables alone. Replace
// only in a separately reviewed activation after private dispatch and expiry QA.
// Fields: sourceProject, sourceOrigin, receiverProject, receiverOrigin,
// transfer (boolean; false is a probe-only release), run (new 128-bit ID), keyVersion (monotonic integer), kid (SPKI SHA-256).
export const stageRelease = null;
