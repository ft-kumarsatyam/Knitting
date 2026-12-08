// The CRM allows 100 requests a minute per API key, fewer than the integration tests make (T24).
// A refused request was not carried out, so wait for the window to pass and send it again.
// Only that refusal is retried; every other answer reaches the test unchanged.
const send = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  for (let attempt = 0; ; attempt++) {
    const response = await send(input, init);

    if (attempt === 3 || !(await response.clone().text()).includes('Rate limit exceeded')) return response;

    console.log('(waiting 21 s for the CRM request limit)');
    await new Promise((resolve) => setTimeout(resolve, 21_000));
  }
};
