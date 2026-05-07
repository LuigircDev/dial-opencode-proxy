const express = require("express");

const app = express();

app.use(express.json({ limit: "100mb" }));

const DIAL_BASE_URL = process.env.DIAL_BASE_URL || "https://ai-proxy.lab.epam.com";
const DIAL_API_KEY = process.env.DIAL_API_KEY;
const DIAL_API_VERSION = process.env.DIAL_API_VERSION || "2025-04-01-preview";
const PORT = Number(process.env.PORT || 8787);

if (!DIAL_API_KEY) {
  console.error("Missing DIAL_API_KEY environment variable.");
  console.error("PowerShell example:");
  console.error('$env:DIAL_API_KEY = "your-api-key"');
  process.exit(1);
}

const MODELS = [
  { id: "claude-sonnet-4-5@20250929", name: "Anthropic Claude Sonnet 4.5" },
  { id: "gpt-5.5-2026-04-24-reasoning", name: "GPT-5.5 Reasoning" },
  { id: "gpt-5.1-codex-mini-2025-11-13", name: "GPT-5.1 Codex Mini" },
  { id: "gpt-5-mini-2025-08-07", name: "GPT-5 Mini" },
  { id: "o4-mini-2025-04-16", name: "OpenAI o4-mini" }
];

function getDialChatUrl(deploymentName) {
  return (
    DIAL_BASE_URL +
    "/openai/deployments/" +
    encodeURIComponent(deploymentName) +
    "/chat/completions?api-version=" +
    encodeURIComponent(DIAL_API_VERSION)
  );
}

function sanitizeRequestBody(body) {
  const sanitized = { ...body };

  // Remove fields that may be specific to some SDKs and not accepted by DIAL.
  delete sanitized.providerOptions;

  return sanitized;
}

app.get("/", function (req, res) {
  res.json({
    status: "ok",
    service: "dial-opencode-proxy",
    dialBaseUrl: DIAL_BASE_URL,
    dialApiVersion: DIAL_API_VERSION,
    models: MODELS.map(function (model) {
      return model.id;
    })
  });
});

app.get("/v1/models", function (req, res) {
  res.json({
    object: "list",
    data: MODELS.map(function (model) {
      return {
        id: model.id,
        object: "model",
        created: 0,
        owned_by: "epam-dial",
        name: model.name
      };
    })
  });
});

app.post("/v1/chat/completions", async function (req, res) {
  const startedAt = Date.now();

  try {
    const incomingBody = req.body;
    const deploymentName = incomingBody.model;

    if (!deploymentName) {
      return res.status(400).json({
        error: {
          message: "Missing required field: model",
          type: "invalid_request_error"
        }
      });
    }

    const dialUrl = getDialChatUrl(deploymentName);

    const dialBody = sanitizeRequestBody({
      ...incomingBody,
      model: deploymentName
    });

    const dialResponse = await fetch(dialUrl, {
      method: "POST",
      headers: {
        "Api-Key": DIAL_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(dialBody)
    });

    res.status(dialResponse.status);

    const contentType = dialResponse.headers.get("content-type");
    if (contentType) {
      res.setHeader("content-type", contentType);
    }

    if (incomingBody.stream && dialResponse.body) {
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const reader = dialResponse.body.getReader();

      while (true) {
        const result = await reader.read();

        if (result.done) {
          break;
        }

        res.write(Buffer.from(result.value));
      }

      return res.end();
    }

    const responseText = await dialResponse.text();
    return res.send(responseText);
  } catch (error) {
    console.error("Proxy error:", error);

    return res.status(500).json({
      error: {
        message: error.message,
        type: "proxy_error"
      }
    });
  } finally {
    const elapsedMs = Date.now() - startedAt;
    console.log(req.method + " " + req.path + " - " + elapsedMs + "ms");
  }
});

app.listen(PORT, "127.0.0.1", function () {
  console.log("DIAL OpenCode proxy running on http://127.0.0.1:" + PORT);
});
  
