exports.handler = async (event) => {
  const target = event.queryStringParameters && event.queryStringParameters.url;

  if (!target) {
    return {
      statusCode: 400,
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: "Missing url parameter",
    };
  }

  let parsed;
  try {
    parsed = new URL(target);
  } catch (_error) {
    return {
      statusCode: 400,
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: "Invalid URL",
    };
  }

  if (!/^https?:$/.test(parsed.protocol)) {
    return {
      statusCode: 400,
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: "Only http(s) URLs are allowed",
    };
  }

  try {
    const response = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      headers: {
        "user-agent": "Accessmatter-RGAA-Checker/1.0",
        accept: "text/html,application/xhtml+xml",
      },
    });

    const body = await response.text();

    return {
      statusCode: response.ok ? 200 : response.status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=120",
      },
      body,
    };
  } catch (error) {
    return {
      statusCode: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: `Upstream fetch error: ${error.message}`,
    };
  }
};
