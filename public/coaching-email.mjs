export function renderEmail(route, message) {
  const podium = route === 'project_podium';
  const link = podium ? 'https://www.7dtraining.app' : 'https://wa.me/573134190663?text=Hi%20Diego%2C%20I%20just%20completed%20the%20free%20assessment%20and%20would%20like%20to%20talk%20about%20coaching.';
  const action = podium ? 'Open Project Podium' : 'Chat with Diego on WhatsApp';
  const category = podium ? 'Project Podium' : '1:1 coaching';
  const headline = podium ? 'Your first week with Project Podium' : 'Your personal training assessment';
  const preview = podium ? 'See where to start and open Project Podium to plan your week.' : 'Your training priorities and a direct way to talk with Diego.';
  const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  // Accept older drafts opened before the branded layout was deployed.
  const body = message.trim().replace(/\r\n/g,'\n').replace(/\n\nDiego\n7D Training\ncoaching@7dtraining\.com$/,'').replace('Get started here: https://www.7dtraining.app','').trim();
  const paragraphs = body.split(/\n\s*\n/).map((p,i) => {
    const copy = escape(p).replaceAll('\n','<br>');
    if (i === 0 && /^Hi .{1,80},$/.test(p)) return `<p style="margin:0 0 14px;font:bold 21px/28px Arial,sans-serif;color:#1e3a8a">${copy}</p>`;
    return `<p style="margin:0 0 16px;font:16px/25px Arial,sans-serif;color:#263752">${copy}</p>`;
  }).join('');
  const text = [body, action + ': ' + link, 'Diego Chaparro\n7D Training\ncoaching@7dtraining.com'].join('\n\n');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media only screen and (max-width:520px){.pad{padding-left:20px!important;padding-right:20px!important}.outer{padding:0!important}.headline{font-size:26px!important;line-height:31px!important}.cta{font-size:15px!important;padding:15px 12px!important}}</style></head>
<body style="margin:0;background:#eff4fc;font-family:Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${preview}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eff4fc"><tr><td align="center" class="outer" style="padding:24px 8px">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" bgcolor="#ffffff" style="max-width:600px;border-radius:16px;overflow:hidden;text-align:left">
<tr><td class="pad" style="padding:0 36px 0 22px"><table width="100%" role="presentation" cellspacing="0" cellpadding="0"><tr><td><img src="https://www.7dtraining.com/assets/images/photo_Logo_7d_Trainign-1757015790518.jpg" width="100" height="100" style="display:block;border:0" alt="7D Training"></td><td align="right" style="color:#1e3a8a;font:bold 12px/18px Arial,sans-serif;letter-spacing:1.5px">${category.toUpperCase()}</td></tr></table></td></tr>
<tr><td class="pad" bgcolor="#1E3A8A" style="padding:28px 36px;border-bottom:4px solid #3b82f6"><h1 class="headline" style="margin:0;color:#fff;font:bold 31px/37px Arial,sans-serif;letter-spacing:-.6px">${headline}</h1></td></tr>
<tr><td class="pad" style="padding:28px 36px 4px;overflow-wrap:anywhere">${paragraphs}</td></tr>
<tr><td class="pad" style="padding:4px 36px 24px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#C2410C" style="border-radius:8px;mso-padding-alt:15px 24px"><a class="cta" href="${link}" target="_blank" style="display:inline-block;border-radius:8px;padding:15px 24px;color:#ffffff;font:bold 16px/21px Arial,sans-serif;text-decoration:none">${action} &rarr;</a></td></tr></table></td></tr>
<tr><td class="pad" style="padding:0 36px 28px;font:15px/23px Arial,sans-serif;color:#475569"><strong style="color:#1e3a8a;font-size:17px">Diego Chaparro</strong><br>Coach, 7D Training<br><a style="color:#1d4ed8" href="mailto:coaching@7dtraining.com">coaching@7dtraining.com</a></td></tr>
<tr><td class="pad" bgcolor="#f8fafc" style="padding:18px 36px;border-top:1px solid #e2e8f0;color:#53627a;font:13px/20px Arial,sans-serif">You received this email because you completed the assessment at <a style="color:#1e3a8a" href="https://www.7dtraining.com/">7D Training</a>.</td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  return {html, text};
}
