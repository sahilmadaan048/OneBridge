// Deterministic canned responses. Used when keys are missing, when incognito
// mode is on, or when a live Azure call fails. Guarantees the demo never breaks.

function translateStub(text) {
  return {
    translated:
      "[Onebridge demo] Hello, we are very interested in moving our platform to the cloud and need a scalable, secure solution.",
    from: "es",
    stub: true,
    original: text
  };
}

function suggestStub(_text) {
  return {
    summary:
      "For a scalable, secure client-facing platform, host the API on Azure Container Apps behind Azure API Management, with Azure OpenAI for intelligence and Azure SQL for persistence.",
    services: [
      "Azure Container Apps",
      "Azure API Management",
      "Azure OpenAI Service",
      "Azure SQL Database",
      "Azure Key Vault"
    ],
    stub: true
  };
}

function notesStub(_text) {
  return {
    summary: [
      "Client wants to migrate their platform to Azure within two quarters.",
      "Security and data residency are top priorities.",
      "Budget approval expected by end of month."
    ],
    actions: [
      "Send proposed Azure architecture diagram by Friday.",
      "Schedule a follow-up security review with the client's CISO.",
      "Prepare a cost estimate for the recommended services."
    ],
    stub: true
  };
}

function emailStub(_text) {
  return {
    subject: "Onebridge — Meeting Recap & Next Steps",
    body:
      "Hi team,\n\nThank you for the productive conversation today. Here is a quick recap of what we discussed and the proposed path forward.\n\nNext steps:\n- Share the proposed Azure architecture and cost estimate.\n- Schedule a security and compliance review.\n- Confirm timelines and budget approval.\n\nBest regards,\nOnebridge",
    stub: true
  };
}

function costStub(_text) {
  return {
    total: "~$650 - $1,100 / month (ballpark)",
    items: [
      { service: "Azure Container Apps", estimate: "$150 - $300" },
      { service: "Azure API Management (Developer)", estimate: "$50" },
      { service: "Azure OpenAI (gpt-4o-mini)", estimate: "$100 - $400 usage-based" },
      { service: "Azure SQL Database (S0)", estimate: "$15 - $75" },
      { service: "Azure Key Vault + monitoring", estimate: "$10 - $30" }
    ],
    assumptions: [
      "Low-to-moderate traffic for a pilot.",
      "Pay-as-you-go pricing, East US.",
      "Excludes data egress and premium support."
    ],
    stub: true
  };
}

function riskStub(_text) {
  return {
    flags: [
      { type: "Data residency", detail: "Client data may need to stay within a specific region — confirm tenant boundary.", severity: "high" },
      { type: "PII", detail: "Conversation may include personal data; ensure encryption and access controls.", severity: "medium" },
      { type: "Compliance", detail: "Verify whether GDPR or industry-specific compliance applies.", severity: "medium" }
    ],
    stub: true
  };
}

function questionsStub(_text) {
  return {
    questions: [
      "What is the expected number of concurrent users at launch?",
      "Are there data residency or compliance requirements (GDPR, HIPAA)?",
      "What is your target go-live date and budget range?",
      "Do you have existing Azure or identity infrastructure to integrate with?",
      "What are the top two success metrics for this project?"
    ],
    stub: true
  };
}

function objectionStub(_text) {
  return {
    response:
      "That's a fair concern. Azure's pay-as-you-go model means you only pay for what you use, and we can start with a small pilot to prove value before scaling. We'll also set budget alerts so there are no surprises.",
    talkingPoint: "Start small, prove ROI, scale with confidence — costs stay predictable.",
    stub: true
  };
}

function askStub(text) {
  return {
    answer:
      "[Onebridge demo] Based on the meeting so far, the client wants a scalable, secure Azure platform. I'd recommend confirming their compliance needs and starting with a small pilot. Ask me anything about the discussion.",
    stub: true,
    original: text
  };
}

module.exports = {
  translateStub,
  suggestStub,
  notesStub,
  emailStub,
  costStub,
  riskStub,
  questionsStub,
  objectionStub,
  askStub
};
