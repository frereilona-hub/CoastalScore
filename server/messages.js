const TEXTS = {
  fr: { subject: (code) => `${code} : votre code CoastalScore`, hello: "Voici votre code de connexion à CoastalScore :", life: "Il fonctionne pendant 10 minutes. Ne le donnez à personne.", ignore: "Vous n’avez rien demandé ? Ignorez cet e-mail." },
  en: { subject: (code) => `${code}: your CoastalScore code`, hello: "Here is your CoastalScore sign-in code:", life: "It works for 10 minutes. Do not give it to anyone.", ignore: "You did not ask for this? Ignore this email." }
};

export function codeMessage(code, language) {
  const { subject, hello, life, ignore } = TEXTS[language];
  return {
    subject: subject(code), text: [hello, code, life, ignore].join("\n\n"),
    html: `<div style="font:16px/1.5 Arial,sans-serif;color:#12293b"><p>${hello}</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px">${code}</p><p>${life}</p><p style="color:#54697a">${ignore}</p></div>`
  };
}
