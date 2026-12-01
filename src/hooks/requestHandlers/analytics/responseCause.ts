const causes = new WeakMap<object, unknown>();

export const attachResponseCause = <T extends object>(
  response: T,
  cause: unknown,
): T => {
  causes.set(response, cause);
  return response;
};

export const hasResponseCause = (response: object) => causes.has(response);

export const getResponseCause = (response: object) => causes.get(response);
