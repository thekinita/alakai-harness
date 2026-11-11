"""Draw standalone proposal images; values are illustrative, not Pajamas tokens."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).parent
ROOT = OUT.parents[3]
BRAND = ROOT / 'packages/client/ui-brand-official/src/client/assets/alakai.png'
FONTS = Path('C:/Windows/Fonts')

def font(size, weight='regular'):
    return ImageFont.truetype(str(FONTS / ('seguisb.ttf' if weight == 'semibold' else 'segoeui.ttf')), size)

def scene(dark, narrow, settings, nav=False, dock=False, overflow=False, menu=False, chooser=False, second=False, search=False, draft=False, effort=False, no_workspace=False, attach_menu=False, model_view=False, scope_menu=False, permission_menu=False, long_names=False):
    w, h = (390, 844) if narrow else (1440, 900)
    p = ({'shell':'#101014','shell2':'#24202c','page':'#18171e','ink':'#f0eef2','muted':'#b0abb5','line':'#49464f','active':'#39373f','hover':'#292830','control':'#26252d','link':'#a9c7ed','purple':'#a989ee'} if dark else {'shell':'#e9e8ed','shell2':'#dcd8e9','page':'#fbfafe','ink':'#242228','muted':'#65616d','line':'#d2cfd7','active':'#dcd9e2','hover':'#f0eef3','control':'#ffffff','link':'#315d9d','purple':'#6d4cb0'})
    im=Image.new('RGB',(w,h),p['shell']); d=ImageDraw.Draw(im)
    def rect(box,fill,outline=None,r=0,width=1):
        if fill is None and outline is None: return
        if r: d.rounded_rectangle(box,radius=r,fill=fill,outline=outline,width=width)
        else: d.rectangle(box,fill=fill,outline=outline,width=width)
    def line(xy,fill=None,width=1): d.line(xy,fill=fill or p['line'],width=width)
    def text(x,y,s,size=14,color=None,weight='regular'): d.text((x,y),s,font=font(size,weight),fill=color or p['ink'])
    def icon(x,y,name,color=None):
        c=color or p['muted']; sw=1.5
        if name=='chat': rect((x+2,y+2,x+16,y+13),None,c,3); line((x+5,y+13,x+4,y+17,x+9,y+13),c)
        elif name=='grid':
            for dx,dy in [(0,0),(8,0),(0,8),(8,8)]: rect((x+dx+2,y+dy+2,x+dx+7,y+dy+7),None,c,1)
        elif name=='gear':
            d.ellipse((x+2,y+2,x+16,y+16),outline=c,width=2); d.ellipse((x+7,y+7,x+11,y+11),outline=c)
        elif name=='folder':
            d.polygon([(x+1,y+4),(x+7,y+4),(x+9,y+6),(x+17,y+6),(x+16,y+15),(x+2,y+15)],outline=c)
        elif name=='plus': line((x+9,y+3,x+9,y+15),c,2);line((x+3,y+9,x+15,y+9),c,2)
        elif name=='menu':
            for dy in (4,9,14):line((x+2,y+dy,x+16,y+dy),c,2)
        elif name=='collapse': line((x+2,y+3,x+2,y+15),c,2);line((x+14,y+9,x+5,y+9),c,2);line((x+9,y+5,x+5,y+9,x+9,y+13),c,2)
        elif name=='chev': line((x+4,y+7,x+9,y+12,x+14,y+7),c,2)
        elif name=='send': line((x+9,y+15,x+9,y+3),c,2);line((x+4,y+8,x+9,y+3,x+14,y+8),c,2)
        elif name=='dots':
            for dx in (4,9,14):d.ellipse((x+dx-1,y+8,x+dx+1,y+10),fill=c)
        elif name=='search':
            d.ellipse((x+2,y+2,x+12,y+12),outline=c,width=2);line((x+11,y+11,x+16,y+16),c,2)
    # Continuous shell, with a subtle visible patch under translucent content.
    a=tuple(bytes.fromhex(p['shell'][1:])); b=tuple(bytes.fromhex(p['shell2'][1:]))
    for y in range(48,h):
        t=(y-48)/(h-48); color=tuple(round(a[i]*(1-t)+b[i]*t) for i in range(3))
        line((0,y,w,y),color,1)
    side = 0 if narrow else 236
    if narrow:
        icon(15,15,'menu',p['ink']); text(48,15,'Settings' if settings else 'New session',14,weight='semibold')
        icon(w-120,15,'search')
    else:
        logo=Image.open(BRAND).convert('RGBA');logo.thumbnail((31,25));im.paste(logo,(14,11),logo);d=ImageDraw.Draw(im);text(51,13,'Alakaʻi Harness',15,weight='semibold')
        sx=(w-420)//2;rect((sx,8,sx+420,40),p['control'],p['line'],6);icon(sx+11,15,'search');text(sx+35,15,'Search current workspace…',13,p['muted'])
    # Header contributions move into the avatar menu on narrow layouts.
    if not narrow and dock:
        rect((w-290,8,w-196,40),p['control'],p['line'],5);text(w-279,15,'Test plugin A',12)
        rect((w-188,8,w-94,40),p['control'],p['line'],5);text(w-177,15,'Test plugin B',12)
    d.ellipse((w-43,9,w-13,39),fill='#594470'); text(w-34,13,'A',14,'#ffffff','semibold')
    if not narrow:
        if chooser: rect((8,58,228,94),p['active'],r=6)
        icon(16,67,'folder');text(42,66,'Select workspace' if no_workspace else 'alakai-harness',14,weight='semibold');icon(202,67,'chev')
        if no_workspace:
            text(16,112,'No workspace selected',13,p['muted'])
        else:
            text(16,112,'PLUGIN NAVIGATION · TEST',11,p['muted'],'semibold')
            icon(19,141,'grid');text(47,140,'Synthetic plugin A',14)
            icon(19,181,'grid');text(47,180,'Synthetic plugin B',14)
            line((16,226,220,226));text(16,243,'CHATS',11,p['muted'],'semibold');icon(199,240,'plus')
            icon(17,274,'chev');text(38,274,'Workspace root',13,weight='semibold');text(38,303,'Review provider settings',13,p['muted'])
            icon(17,338,'chev');text(38,338,'frontend',13,weight='semibold')
            if dock: rect((8,365,228,394),p['active'],r=5)
            text(38,372,'Improve session search',13,p['muted']);text(38,400,'Document the release',13,p['muted'])
        line((16,h-60,220,h-60));icon(19,h-43,'collapse');text(47,h-44,'Collapse sidebar',14,p['muted'])
    # Surface blends color into shell without dimming text; edges flush at right and bottom.
    bg=Image.new('RGBA',(w-side,h-48), (24,23,30,204) if dark else (255,255,255,204))
    mask=Image.new('L',bg.size,0);md=ImageDraw.Draw(mask);md.rounded_rectangle((0,0,w-side+20,h-48+20),radius=12,fill=204)
    im.paste(bg,(side,48),mask);d=ImageDraw.Draw(im)
    line((side+12,48,w,48));line((side,60,side,h))
    if settings:
        left=side+(20 if narrow else 32); text(left,70,'Settings',21,weight='semibold')
        if narrow:
            text(left,115,'General',14,weight='semibold');text(left+85,115,'Account',14,p['muted']);text(left+168,115,'Models',14,p['muted']);line((left,143,w,143));rect((left,142,left+57,144),p['purple']); content=left; y=164; cw=w-40
        else:
            navx=left;content=side+250;y=128;cw=min(665,w-content-48)
            text(navx,131,'General',14,weight='semibold');rect((navx-10,121,side+214,157),p['active'],r=5);text(navx,131,'General',14,weight='semibold')
            text(navx,176,'Account',14,p['muted']);text(navx,216,'Models',14,p['muted']);text(navx,256,'Plugins',14,p['muted'])
        text(content,y,'General',20,weight='semibold');text(content,y+37,'Appearance',15,weight='semibold');line((content,y+67,content+cw,y+67))
        text(content,y+83,'Theme',14,weight='semibold');text(content,y+106,'Choose how Alakaʻi looks on this device.',13,p['muted'])
        rect((content,y+137,content+min(cw,320),y+173),p['control'],p['line'],5);text(content+11,y+145,'System',14);icon(content+min(cw,320)-27,y+146,'chev')
        line((content,y+199,content+cw,y+199));text(content,y+218,'Show coding view',14,weight='semibold')
        text(content,y+244,'Shows trajectory, code diffs,',13,p['muted']);text(content,y+263,'and all Agent presets',13,p['muted'])
        rect((content+cw-39,y+219,content+cw,y+240),p['purple'],r=11);d.ellipse((content+cw-20,y+222,content+cw-5,y+237),fill='white')
        line((content,y+302,content+cw,y+302));text(content,y+319,'Language',14,weight='semibold');text(content,y+343,'Choose the interface language.',13,p['muted'])
        rect((content,y+373,content+min(cw,320),y+409),p['control'],p['line'],5);text(content+11,y+381,'English',14);icon(content+min(cw,320)-27,y+382,'chev')
    else:
        x=side+20; text(x,66,'Improve session search' if dock else 'New session',14,weight='semibold');text(w-(440 if dock else 104),66,'Chat',14,weight='semibold');line((side,96,w,96));
        end=w-336 if dock else w
        center=side+(end-side)//2
        title='He aha nā mea ma ka papa hana o kēia lā?' if no_workspace or long_names else ('Mākaukau ke mākaukau ʻoe' if second else 'He aha kou manaʻo i kēia lā?')
        cw=min(720,end-side-40);cx=side+(end-side-cw)//2;ch=(270 if narrow else 322) if draft else 108
        if not dock:
            size=21 if narrow else 25; lines=[]; line_text=''
            for word in title.split():
                candidate=f'{line_text} {word}'.strip()
                if line_text and d.textlength(candidate,font=font(size,'semibold'))>end-side-40:
                    lines.append(line_text);line_text=word
                else: line_text=candidate
            lines.append(line_text)
            line_step=28 if narrow else 32
            bounds=[d.textbbox((0,0),item,font=font(size,'semibold')) for item in lines]
            text_height=(len(lines)-1)*line_step + bounds[-1][3]-bounds[0][1]
            top=96+(h-96-(66+text_height+22+36+ch))//2+66
            logo=Image.open(BRAND).convert('RGBA');logo.thumbnail((52,44));im.paste(logo,(int(center-logo.width/2),top-60),logo);d=ImageDraw.Draw(im)
            for i,hero_line in enumerate(lines):
                tw=d.textlength(hero_line,font=font(size,'semibold'))
                text(int(center-tw/2),top-bounds[0][1]+i*line_step,hero_line,size,weight='semibold')
            cy=top+text_height+22+36
        else:
            text(side+48,160,'Find the current workspace’s session search.',15);text(side+48,210,'I’ll inspect the workspace navigation and its search behavior.',14,p['muted']);cy=int(h*.48)
        if no_workspace:
            text(int(center-85),cy+14,'Add a workspace to start',15,weight='semibold')
            rect((int(center-65),cy+49,int(center+65),cy+85),p['purple'],r=6);text(int(center-49),cy+57,'Add workspace',14,'#ffffff','semibold')
        composer_fill='#29292d' if dark else '#f0eff2'
        if no_workspace: cy=h+20
        rect((cx,cy,cx+cw,cy+ch),composer_fill,p['line'],22)
        if draft:
            # Generic synthetic thumbnails; no real user screenshot is embedded.
            count=2 if narrow else 4; tw=104 if narrow else 125; th=80 if narrow else 122
            for i in range(count):
                tx=cx+14+i*(tw+8);ty=cy+13;rect((tx,ty,tx+tw,ty+th),'#17171b' if dark else '#dcdbe1',p['line'],9)
                if i==0:
                    thumb=Image.open(BRAND).convert('RGBA');thumb.thumbnail((tw-12,th-12));im.paste(thumb,(tx+(tw-thumb.width)//2,ty+(th-thumb.height)//2),thumb);d=ImageDraw.Draw(im)
                else:
                    rect((tx+8,ty+8,tx+tw-8,ty+19),'#45434c' if dark else '#bdbac7',r=3)
                    for j in range(3): line((tx+9,ty+31+j*12,tx+tw-20-j*8,ty+31+j*12),'#77727d' if dark else '#92909b',2)
            texty=cy+th+25
            if narrow:
                text(cx+16,texty,'Compare search in this workspace.',14);text(cx+16,texty+21,'Summarize the relevant results',14);text(cx+16,texty+42,'and suggest next steps.',14)
            else:
                text(cx+16,texty,'Compare search behavior in the current workspace.',14);text(cx+16,texty+21,'Inspect session titles and relevant content, then summarize',14)
                text(cx+16,texty+42,'the results and suggest practical next steps.',14);text(cx+16,texty+63,'Keep the existing workspace context and draft intact.',14)
        else:
            text(cx+18,cy+18,'Describe what you want to build…',14,p['muted'])
        # Scope and existing mode sit in a separate row above the composer.
        row=cy-36
        if not no_workspace:
            icon(cx+8,row+6,'folder');text(cx+31,row+6,'frontend  ·  locked' if dock else ('long-project-na…' if long_names else 'Workspace root'),12,p['muted'])
            if not dock: icon(cx+131,row+5,'chev')
            text(cx+164,row+6,'Standard mode',12,p['muted']);icon(cx+252,row+5,'chev')
        bar=cy+ch-43
        icon(cx+17,bar+9,'plus')
        text(cx+45,bar+9,'Workspace Write' if not narrow else 'Write',12,p['muted']);icon(cx+(143 if not narrow else 79),bar+8,'chev')
        if narrow:
            text(cx+cw-190,bar+9,'V4-Flash High',12,p['ink']);icon(cx+cw-101,bar+8,'chev')
        else:
            text(cx+cw-260,bar+9,'DeepSeek-V4-Flash',12,p['ink']);text(cx+cw-147,bar+9,'Max' if effort else 'High',12,p['muted']);icon(cx+cw-112,bar+8,'chev')
        d.ellipse((cx+cw-44,bar+3,cx+cw-12,bar+35),fill=p['purple'] if draft else p['active']);icon(cx+cw-37,bar+10,'send','#ffffff' if draft else None)
    if dock:
        dx=w-336
        # The dock occupies the action surface and meets the right and bottom edges.
        line((dx,48,dx,h));layer=Image.new('RGBA',(w-dx-1,h-49),(35,34,42,180) if dark else (255,255,255,180));im.paste(layer,(dx+1,49),layer);d=ImageDraw.Draw(im)
        rect((dx+8,55,dx+132,89),p['active'],r=5);text(dx+18,63,'Files',13,weight='semibold');text(dx+105,63,'×',14,p['muted'])
        icon(dx+143,64,'plus');rect((dx+178,67,dx+192,79),None,p['muted'],1);line((dx+185,67,dx+185,79),p['muted'])
        rect((dx+215,67,dx+228,79),None,p['muted'],1);icon(dx+257,64,'collapse');line((dx,96,w,96))
        text(dx+18,120,'alakai-harness',14,weight='semibold');icon(dx+278,120,'plus')
        icon(dx+18,157,'folder');text(dx+45,156,'packages',14)
        icon(dx+18,192,'folder');text(dx+45,191,'docs',14)
        icon(dx+18,227,'folder');text(dx+45,226,'scripts',14)
        line((dx+15,h-64,w-15,h-64));text(dx+18,h-46,'Workspace files',12,p['muted'])
    if overflow:
        # Menu items are synthetic contributions, not product widget claims.
        mx=w-226;my=46
        rect((mx,my,w-12,my+112),p['control'],p['line'],6)
        text(mx+12,my+11,'PLUGIN CONTRIBUTIONS',11,p['muted'],'semibold')
        text(mx+12,my+40,'Test plugin A',14);text(mx+12,my+75,'Test plugin B',14)
    if menu:
        mx=w-(280 if not narrow else 270);my=46;mw=266 if not narrow else 258
        rect((mx,my,mx+mw,my+(333 if narrow else 250)),p['control'],p['line'],6)
        rect((mx+5,my+5,mx+mw-5,my+58),p['active'],r=4);text(mx+14,my+10,'Account',14,weight='semibold');text(mx+14,my+33,'Local account',12,p['muted']);line((mx+8,my+62,mx+mw-8,my+62))
        icon(mx+14,my+78,'gear');text(mx+40,my+78,'Settings',14);icon(mx+14,my+114,'grid');text(mx+40,my+114,'Plugins',14)
        line((mx+8,my+147,mx+mw-8,my+147));icon(mx+14,my+159,'gear');text(mx+40,my+158,'Account settings',13,p['muted'])
        if narrow:
            line((mx+8,my+250,mx+mw-8,my+250));text(mx+14,my+258,'HEADER PLUGINS · TEST',11,p['muted'],'semibold')
            text(mx+40,my+279,'Test plugin A',13);text(mx+40,my+305,'Test plugin B',13)
    if chooser:
        ax=8;ay=96;rect((ax,ay,ax+220,ay+154),p['control'],p['line'],6)
        text(ax+14,ay+11,'Switch workspace',14,weight='semibold');line((ax+8,ay+40,ax+212,ay+40))
        line((ax+14,ay+60,ax+18,ay+64,ax+25,ay+55),p['ink'],2);text(ax+30,ay+52,'alakai-harness',14);text(ax+30,ay+86,'documentation',14);text(ax+14,ay+120,'+  Add workspace',14,p['link'])
    if search:
        if narrow:
            overlay=Image.new('RGBA',(w,h),(0,0,0,150));im.paste(overlay,(0,0),overlay);d=ImageDraw.Draw(im)
            sx=12;sy=55;sw=w-24
        else: sx=(w-650)//2;sy=44;sw=650
        if narrow:
            rect((sx,sy,sx+sw,sy+385),p['control'],p['line'],7);text(sx+14,sy+9,'Search',15,weight='semibold');text(sx+sw-50,sy+10,'Close',13,p['link']);sy+=40
        else: rect((sx,sy,sx+sw,sy+344),p['control'],p['line'],7)
        rect((sx+8,sy+8,sx+sw-8,sy+45),None,p['purple'],5,2);icon(sx+18,sy+17,'search');text(sx+43,sy+15,'search',14);text(sx+sw-34,sy+16,'×',16,p['muted'])
        text(sx+14,sy+60,'CHATS · CURRENT WORKSPACE',11,p['muted'],'semibold')
        text(sx+16,sy+87,'Improve session search',14,weight='semibold');text(sx+16,sy+110,'alakai-harness',12,p['muted'])
        text(sx+16,sy+142,'Search notes',14);text(sx+16,sy+165,'alakai-harness',12,p['muted']);line((sx+12,sy+193,sx+sw-12,sy+193))
        text(sx+14,sy+207,'SYNTHETIC SOURCE EXAMPLE',11,p['muted'],'semibold')
        text(sx+16,sy+235,'Example role result',14);text(sx+16,sy+267,'Example repository result',14)
        text(sx+16,sy+311,'Results shown for the selected workspace',12,p['muted'])
    if effort:
        ex=cx+cw-270;ey=bar-(152 if model_view else 104)
        rect((ex,ey,ex+248,bar-8),p['control'],p['line'],17)
        if model_view:
            text(ex+14,ey+10,'‹  Back',13,p['ink']);text(ex+87,ey+10,'Choose model',13,weight='semibold')
            line((ex+12,ey+36,ex+236,ey+36))
            rect((ex+8,ey+43,ex+240,ey+71),p['active'],r=5);text(ex+16,ey+47,'DeepSeek-V4-Flash',13)
            line((ex+216,ey+55,ex+220,ey+59,ex+228,ey+50),p['ink'],2)
            text(ex+16,ey+83,'DeepSeek-V4-Pro',13,p['muted'])
        else:
            text(ex+100,ey+10,'Max',14,p['purple'],'semibold');text(ex+65,ey+32,'DeepSeek-V4-Flash  ›',12,p['muted'])
            line((ex+18,ey+16,ex+23,ey+10,ex+21,ey+16,ex+27,ey+16,ex+21,ey+23),p['muted'],1)
            d.arc((ex+218,ey+10,ex+232,ey+24),20,315,fill=p['muted'],width=2);line((ex+218,ey+9,ex+218,ey+15,ex+224,ey+14),p['muted'],1)
            rect((ex+12,ey+62,ex+236,ey+84),p['active'],r=11);rect((ex+12,ey+62,ex+224,ey+84),p['purple'],r=11)
            for x in (ex+24,ex+124,ex+224):d.ellipse((x-2,ey+71,x+2,ey+75),fill=p['muted'])
            d.ellipse((ex+210,ey+59,ex+238,ey+87),fill='#ffffff',outline=p['line'])
    if attach_menu:
        ax=cx+8;ay=cy-96;rect((ax,ay,ax+cw-16,ay+86),p['control'],p['line'],12)
        icon(ax+15,ay+13,'folder');text(ax+42,ay+12,'File',14)
        text(ax+42,ay+42,'Add files or images',12,p['muted'])
    if scope_menu:
        ax=cx+8;ay=row-149;rect((ax,ay,ax+235,ay+144),p['control'],p['line'],10)
        text(ax+12,ay+10,'Chat scope',13,weight='semibold');line((ax+8,ay+36,ax+227,ay+36))
        text(ax+15,ay+45,'Workspace root',13);line((ax+205,ay+52,ax+209,ay+56,ax+217,ay+47),p['ink'],2)
        text(ax+15,ay+76,'frontend',13);line((ax+8,ay+103,ax+227,ay+103));text(ax+15,ay+112,'+  Add project',13,p['link'])
    if permission_menu:
        # Catalog fixture, not a claim that any current preset enforces scope.
        ax=cx+30;ay=bar-302;rect((ax,ay,ax+405,ay+293),p['control'],p['line'],12)
        text(ax+14,ay+10,'Permission · example catalog',13,p['muted'])
        rect((ax+6,ay+39,ax+399,ay+92),p['hover'],r=6)
        icon(ax+14,ay+53,'gear');text(ax+41,ay+43,'Read Only',14);text(ax+41,ay+65,'Read-only sandbox; asks for approval',12,p['muted'])
        rect((ax+6,ay+94,ax+399,ay+147),p['active'],r=6)
        icon(ax+14,ay+108,'folder');text(ax+41,ay+98,'Workspace Write',14);text(ax+41,ay+120,'Workspace-write sandbox; asks for approval',12,p['muted'])
        line((ax+373,ay+113,ax+377,ay+117,ax+385,ay+107),p['ink'],2)
        icon(ax+14,ay+163,'gear');text(ax+41,ay+153,'Full access · unavailable',14,p['muted']);text(ax+41,ay+175,'Fewer confirmations; scope must stay fixed',12,p['muted'])
        icon(ax+14,ay+218,'gear');text(ax+41,ay+208,'Auto review · EXP · unavailable',14,p['muted']);text(ax+41,ay+230,'Experimental model review; no sandbox today',12,p['muted'])
        line((ax+14,ay+258,ax+391,ay+258));text(ax+14,ay+268,'Unverified isolation: agent execution stays disabled',12,p['muted'])
    if nav:
        overlay=Image.new('RGBA',(w,h-48),(0,0,0,100)); im.paste(overlay,(0,48),overlay);d=ImageDraw.Draw(im)
        rect((0,0,287,h),p['shell']);logo=Image.open(BRAND).convert('RGBA');logo.thumbnail((31,25));im.paste(logo,(14,11),logo);d=ImageDraw.Draw(im);text(52,13,'Alakaʻi Harness',15,weight='semibold')
        icon(17,67,'folder');text(43,66,'Select workspace' if no_workspace else 'alakai-harness',14,weight='semibold');icon(250,67,'chev')
        if no_workspace:
            text(16,112,'No workspace selected',13,p['muted'])
        else:
            text(16,112,'PLUGIN NAVIGATION · TEST',11,p['muted'],'semibold')
            icon(19,143,'grid');text(47,142,'Synthetic plugin A',14);icon(19,183,'grid');text(47,182,'Synthetic plugin B',14)
            line((16,224,272,224));text(16,241,'CHATS',11,p['muted'],'semibold');icon(245,239,'plus')
            icon(17,273,'chev');text(38,273,'Workspace root',13,weight='semibold');text(46,302,'Review provider settings',13,p['muted'])
            icon(17,336,'chev');text(38,336,'frontend',13,weight='semibold');text(46,366,'Improve session search',13,p['muted'])
        line((16,h-60,272,h-60));icon(19,h-43,'collapse');text(47,h-44,'Collapse sidebar',14,p['muted'])
    suffix=('narrow' if narrow else 'wide')+'-'+('dark' if dark else 'light')+'-'+('long-names' if long_names else ('permission' if permission_menu else ('no-workspace' if no_workspace else ('scope-menu' if scope_menu else ('attachments-menu' if attach_menu else ('model-view' if model_view else ('effort' if effort else ('search' if search else ('draft' if draft else ('workspace-b' if second else ('workspace' if chooser else ('account' if menu else ('dock' if dock else ('overflow' if overflow else ('navigation' if nav else ('settings' if settings else 'chat'))))))))))))))))
    if nav and no_workspace: suffix='narrow-dark-navigation-no-workspace'
    im.save(OUT / (suffix+'.png'))
    if effort:
        detail=im.crop((ex-12,ey-8,ex+260,bar+40));detail.resize((detail.width*2,detail.height*2),Image.Resampling.LANCZOS).save(OUT / ('model-view-detail.png' if model_view else 'effort-detail.png'))

for args in [(False,False,False),(True,False,True),(False,True,True),(True,True,False),(True,True,False,True),(True,False,False,False,True),(False,False,False,False,False,False,True),(True,False,False,False,False,False,False,True),(True,True,False,False,False,False,True),(False,False,False,False,False,False,True,False,True),(True,False,False,False,False,False,False,False,False,True),(False,True,False,False,False,False,False,False,False,True),(False,False,False,False,False,False,False,False,False,False,True),(True,False,False,False,False,False,False,False,False,False,True),(True,True,False,False,False,False,False,False,False,False,True)]: scene(*args)
scene(True,False,False,draft=True,effort=True)
scene(True,False,False,draft=True,effort=True,model_view=True)
scene(True,False,False)
scene(True,False,False,menu=True,no_workspace=True)
scene(True,True,False,no_workspace=True)
scene(True,False,False,draft=True,attach_menu=True)
scene(True,False,False,scope_menu=True)
scene(True,False,False,permission_menu=True)
scene(True,True,False,long_names=True)
scene(True,True,False,nav=True,no_workspace=True)
