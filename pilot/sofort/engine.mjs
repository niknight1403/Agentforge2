export function draft(raw,trade){
 const text=raw.trim().toLowerCase();
 if(text.length<10 || text.length>4000) throw Error('Bitte 10 bis 4.000 Zeichen eingeben.');
 const issue=/reklam|beschwer|rechnung|mangel|mängel|unzufrieden/.test(text);
 const service=/störung|defekt|ausfall|funktioniert nicht|kaputt|kein warm/.test(text);
 const topic=issue?'Reklamation':service?'Störungsmeldung':/angebot|preis|kostet|kosten/.test(text)?'Angebotsanfrage':/termin|besichtigung|wann/.test(text)?'Terminwunsch':'Projektanfrage';
 const questions=[];
 if(issue) questions.push('Auf welchen Auftrag und welche Position bezieht sich Ihre Rückmeldung?');
 else {
 if(!/\b\d{5}\b/.test(text))questions.push('Wie lautet die Postleitzahl des Einsatzortes?');
 if(service) questions.push('Seit wann tritt die Störung auf und welche Meldung wird angezeigt?');
 else if(trade==='Boden'&&!/\d\s*(m²|qm|m2|quadratmeter)/.test(text))questions.push('Wie groß ist die Fläche und welcher Untergrund ist vorhanden?');
 else if(trade==='Elektro') questions.push('Geht es um eine neue Installation oder um eine Erweiterung im Bestand?');
 else if(trade==='SHK')questions.push('Welche Anlage ist aktuell eingebaut?');
 if(!/montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|\d+\.\d+|morgen|heute|nächste woche/.test(text))questions.push('Welcher Zeitraum passt Ihnen?');
 }
 const step=issue?'Auftrag abgleichen':service?'Fachkraft einbeziehen':'Kapazität prüfen';
 return {topic,step,reply:['Guten Tag,',issue?'vielen Dank für Ihre Rückmeldung. Wir möchten den Vorgang sorgfältig prüfen.':service?'danke für Ihre Meldung. Für die fachliche Einschätzung benötigen wir noch einige Angaben.':'vielen Dank für Ihre Anfrage im Bereich '+trade+'.',questions.join('\n'),issue?'Nach Prüfung der Unterlagen melden wir uns zum weiteren Vorgehen.':'Anschließend prüfen wir die Verfügbarkeit und melden uns mit einem Vorschlag.','Freundliche Grüße'].filter(Boolean).join('\n\n')};
}
export function tarif(n){
 if(!Number.isInteger(n)||n<1)return 'Bitte eine positive ganze Zahl eingeben';
 return n<=200?'Starter · 49 €/Monat':n<=1000?'Pro · 99 €/Monat':n<=5000?'Business · 199 €/Monat':'Individuelle Abstimmung';
}
