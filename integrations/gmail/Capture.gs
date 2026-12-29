function showCapture() {
  const action = CardService.newAction().setFunctionName('captureSelected');
  const section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText('Extract a suggested company, role and stage from this message only. Review before copying.'))
    .addWidget(CardService.newTextButton().setText('Review job details').setOnClickAction(action));
  return [CardService.newCardBuilder().addSection(section).build()];
}

function captureSelected(e) {
  GmailApp.setCurrentMessageAccessToken(e.gmail.accessToken);
  const message = GmailApp.getMessageById(e.gmail.messageId);
  const text = message.getSubject() + '\n' + message.getPlainBody().slice(0, 12000);
  const match = text.match(/(?:applying for|application for|interview for)\s+(?:the )?([^\r\n]{1,160}?)\s+(?:at|with)\s+([^\r\n.!?]{1,160})/i);
  const company = text.match(/^(?:company|employer):[ \t]*([^\r\n]{1,160})/im);
  const role = text.match(/^(?:role|position):[ \t]*([^\r\n]{1,160})/im);
  const stage = /\binterview\b/i.test(text) ? 'Interview' : /\bassessment\b/i.test(text) ? 'Assessment' :
    /thank(?:s| you) for applying|received your application/i.test(text) ? 'Applied' : 'Verify';
  const summary = ['Company: ' + (company ? company[1] : match ? match[2] : ''),
    'Role: ' + (role ? role[1] : match ? match[1] : ''), 'Stage: ' + stage].join('\n');
  const section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText('Review and copy these lines into Connections in LifeOS. Check dates yourself.'))
    .addWidget(CardService.newTextInput().setFieldName('summary').setMultiline(true).setTitle('Application').setValue(summary));
  const card = CardService.newCardBuilder().addSection(section).build();
  return CardService.newActionResponseBuilder().setNavigation(CardService.newNavigation().pushCard(card)).build();
}

