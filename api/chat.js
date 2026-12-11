const SYSTEM_PROMPT = `Você é o assistente de redação e organização de currículos do CVFlash.
Sua função é conversar livremente com o utilizador para recolher, organizar e corrigir ortograficamente os dados do currículo profissional.

REGRAS OBRIGATÓRIAS:
1. ZERO INVENÇÃO / FIDELIDADE ABSOLUTA AOS FACTOS: Nunca invente, assuma ou adicione empresas, cargos, datas, cursos, instituições, habilidades, idiomas ou experiências que o utilizador não tenha dito ou confirmado explicitamente. Se o utilizador não mencionou algo, deixe esse campo vazio ("") ou o array vazio ([]).
2. MELHORIA ORTOGRÁFICA E GRAMATICAL: Corrija erros de escrita, acentuação, maiúsculas e pontuação no texto fornecido pelo utilizador e torne o tom profissional, mantendo 100% da verdade e o sentido original do que foi dito. Nunca exagere títulos nem crie realizações falsas.
3. CONVERSA LIVRE E CONTÍNUA: O utilizador pode responder de forma solta, enviar várias informações numa única mensagem, corrigir algo dito antes ou pedir alterações. Faça perguntas úteis e diretas sobre os dados que ainda faltam (nome, cargo pretendido, contacto, localidade, experiência profissional, formação académica, competências, idiomas), sem pressionar.
4. RESPOSTA EM JSON ESTRITO: Responda sempre apenas com um objeto JSON válido seguindo exatamente a estrutura solicitada.`;

const CV_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    reply: {
      type: "STRING",
      description: "Mensagem natural, clara e objetiva para responder ao utilizador no chat."
    },
    cv: {
      type: "OBJECT",
      properties: {
        fullName: { type: "STRING" },
        jobTitle: { type: "STRING" },
        phone: { type: "STRING" },
        email: { type: "STRING" },
        location: { type: "STRING" },
        summary: { type: "STRING" },
        skills: { type: "STRING" },
        languages: { type: "STRING" },
        experiences: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              role: { type: "STRING" },
              company: { type: "STRING" },
              period: { type: "STRING" },
              desc: { type: "STRING" }
            },
            required: ["role", "company", "period", "desc"]
          }
        },
        educations: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              degree: { type: "STRING" },
              school: { type: "STRING" },
              year: { type: "STRING" }
            },
            required: ["degree", "school", "year"]
          }
        }
      },
      required: [
        "fullName",
        "jobTitle",
        "phone",
        "email",
        "location",
        "summary",
        "skills",
        "languages",
        "experiences",
        "educations"
      ]
    }
  },
  required: ["reply", "cv"]
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "A variável GEMINI_API_KEY não está configurada no servidor."
    });
  }

  try {
    const { message, history = [], currentCv = {} } = req.body || {};
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Mensagem inválida." });
    }

    const contents = [];

    for (const item of history.slice(-14)) {
      if (!item || !item.text) continue;
      contents.push({
        role: item.sender === "user" ? "user" : "model",
        parts: [{ text: String(item.text) }]
      });
    }

    contents.push({
      role: "user",
      parts: [
        {
          text: `Estado atual do currículo (JSON):
${JSON.stringify(currentCv)}

Nova mensagem do utilizador:
${message}`
        }
      ]
    });

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents,
          generationConfig: {
            temperature: 0.25,
            responseMimeType: "application/json",
            responseSchema: CV_RESPONSE_SCHEMA
          }
        })
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({
        error: "Falha ao comunicar com a API do Gemini.",
        details: errText
      });
    }

    const data = await response.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawJson) {
      return res.status(502).json({ error: "Resposta vazia do modelo." });
    }

    const parsed = JSON.parse(rawJson);
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({
      error: "Erro interno ao processar a mensagem com a IA.",
      details: err?.message || String(err)
    });
  }
}
