"""
Estación NFC · Sistema de activos Grupo Firme (Departamento de TICS)
Autor: Oscar Cota Latorre

Programa con ventana para el lector/grabador USB (tipo ACR122U) y el ERP en el navegador:
  • LEER: al acercar un sticker escribe su número en el campo donde esté el cursor + Enter.
  • GRABAR: si copiaste el enlace de un activo en el ERP (Etiquetas NFC → "1 · Enlace" → Copiar),
    el siguiente sticker se graba con ese enlace y se liga (manda "número#G" + Enter).
  • PESTAÑA LEER: con sesión del ERP muestra la información del activo ligado al sticker.
  • PESTAÑA ESCRIBIR: buscas el activo en el ERP, acercas el sticker y se graba y se liga.
  • DIAGNÓSTICO: revisa el servicio de tarjetas inteligentes de Windows y el driver del lector.
"""
import os
import queue
import subprocess
import sys
import threading
import time
import webbrowser
import tkinter as tk
from tkinter import ttk, messagebox

FALTA = None
try:
    from smartcard.System import readers
    from smartcard.Exceptions import NoCardException, CardConnectionException
    import pyperclip
    from pynput.keyboard import Controller, Key
except ImportError as e:  # se avisa en la ventana
    FALTA = str(e)

APP = 'Estación NFC · Grupo Firme'
ERP_NFC = 'https://activos.gfmexico.mx/#/etiquetas-nfc'
DRIVER_ACS = 'https://www.acs.com.hk/en/driver/3/acr122u-usb-nfc-reader/'
DOMINIO = 'activos.gfmexico.mx/#/q/'
NAVY, TURQ, FONDO, TEXTO, GRIS = '#1A3D7C', '#00B5B8', '#F4F7FB', '#14213D', '#6B7A90'
SIN_VENTANA = 0x08000000 if os.name == 'nt' else 0
AQUI = os.path.dirname(os.path.abspath(__file__))


# ───────────────────────── NFC ─────────────────────────
def apdu(con, cmd):
    data, sw1, sw2 = con.transmit(cmd)
    if (sw1, sw2) != (0x90, 0x00):
        raise IOError(f'el lector respondió {sw1:02X}{sw2:02X}')
    return data


def uid_de(con):
    return ''.join(f'{b:02X}' for b in apdu(con, [0xFF, 0xCA, 0x00, 0x00, 0x00]))


def leer_paginas(con, pagina):
    return apdu(con, [0xFF, 0xB0, 0x00, pagina, 0x10])


def ndef_url(url):
    prefijo, resto = 0x00, url
    for codigo, p in ((0x04, 'https://'), (0x03, 'http://')):
        if url.startswith(p):
            prefijo, resto = codigo, url[len(p):]
            break
    carga = [prefijo] + list(resto.encode('utf-8'))
    registro = [0xD1, 0x01, len(carga), 0x55] + carga
    tlv = [0x03, len(registro)] + registro + [0xFE]
    while len(tlv) % 4:
        tlv.append(0x00)
    return tlv


def grabar(con, url):
    cc = leer_paginas(con, 3)[:4]
    if cc[0] != 0xE1:
        raise IOError('el sticker no es NTAG (parece MIFARE Classic): no se le puede grabar el enlace; usa NTAG213/215/216')
    datos = ndef_url(url)
    if len(datos) > cc[2] * 8:
        raise IOError(f'no cabe: ocupa {len(datos)} bytes y el sticker tiene {cc[2] * 8}')
    if cc[3] != 0x00:
        raise IOError('el sticker está bloqueado contra escritura')
    for i in range(0, len(datos), 4):
        apdu(con, [0xFF, 0xD6, 0x00, 4 + i // 4, 0x04] + datos[i:i + 4])
    leido = []
    for p in range(4, 4 + (len(datos) + 15) // 16 * 4, 4):
        leido += leer_paginas(con, p)
    if leido[:len(datos)] != datos:
        raise IOError('la verificación no coincidió; vuelve a acercarlo')


def secuencia():
    """Número que Windows sube cada vez que se copia algo (aunque sea el mismo texto)."""
    try:
        import ctypes
        return int(ctypes.windll.user32.GetClipboardSequenceNumber())
    except Exception:
        return None


VIGENCIA = 180  # segundos: un enlace copiado hace más de 3 min ya no se graba (evita grabar el activo equivocado)


def enlace_copiado():
    try:
        t = (pyperclip.paste() or '').strip()
    except Exception:
        return None
    return t if DOMINIO in t and t.startswith('http') and len(t) < 200 else None


# ───────────────────────── Diagnóstico Windows ─────────────────────────
PS_DIAG = r"""
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$s=Get-Service SCardSvr -EA SilentlyContinue
if($s){"SERVICIO|$($s.Status)|$($s.StartType)"}else{"SERVICIO|NoExiste|"}
Get-PnpDevice -PresentOnly -EA SilentlyContinue | ?{
  $_.Class -match 'SmartCard' -or $_.InstanceId -match 'VID_072F' -or
  ($_.Status -ne 'OK' -and $_.InstanceId -match '^USB\\VID') -or
  ($_.Class -eq 'Keyboard' -and $_.InstanceId -match 'VID_')
} | %{ "DISP|$($_.Status)|$($_.Class)|$($_.FriendlyName)|$($_.InstanceId)" }
"""

PS_REPARAR = ("Set-Service SCardSvr -StartupType Automatic; Start-Service SCardSvr; "
              "Set-Service ScDeviceEnum -StartupType Manual -EA SilentlyContinue; "
              "Restart-Service ScDeviceEnum -EA SilentlyContinue")


def powershell(script):
    r = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
                       capture_output=True, text=True, encoding='utf-8', errors='replace',
                       creationflags=SIN_VENTANA, timeout=40)
    return r.stdout


def diagnosticar(hay_lector):
    """Regresa (lineas, sugerencia) en español."""
    if os.name != 'nt':
        return ['Diagnóstico disponible solo en Windows.'], None
    try:
        out = powershell(PS_DIAG)
    except Exception as e:
        return [f'No se pudo revisar Windows: {e}'], None
    lineas, sug = [], None
    serv, lectores, acs_mal, teclados = None, [], [], []
    for l in out.splitlines():
        p = l.strip().split('|')
        if p[0] == 'SERVICIO':
            serv = (p[1], p[2] if len(p) > 2 else '')
        elif p[0] == 'DISP' and len(p) >= 5:
            estado, clase, nombre, iid = p[1], p[2], p[3], p[4]
            if clase.lower().startswith('smartcard') and estado == 'OK':
                lectores.append(nombre)
            if 'VID_072F' in iid.upper() and estado != 'OK':
                acs_mal.append(f'{nombre or "Lector ACS"} ({estado})')
            elif estado != 'OK' and clase.lower() != 'keyboard':
                lineas.append(f'⚠ Dispositivo USB con problema: {nombre or iid} ({estado})')
            if clase == 'Keyboard':
                teclados.append(nombre)
    if serv:
        ok = serv[0] == 'Running'
        lineas.insert(0, ('✓' if ok else '✗') + f' Servicio "Tarjeta inteligente" de Windows: '
                      f'{"funcionando" if ok else serv[0]} (inicio: {serv[1] or "?"})')
    if lectores:
        lineas.append('✓ Windows ve el lector: ' + ', '.join(lectores))
    else:
        lineas.append('✗ Windows no tiene ningún lector de tarjetas (PC/SC) instalado.')
    for a in acs_mal:
        lineas.append(f'✗ El lector ACS está conectado pero sin driver: {a}')
    if len(teclados) > 1:
        lineas.append(f'• Teclados USB detectados: {len(teclados)} (si tu lector es "tipo teclado", es uno de ellos)')

    if acs_mal:
        sug = 'driver'
    elif lectores and not hay_lector:
        sug = 'servicio'
    elif serv and serv[0] != 'Running':
        sug = 'servicio'
    elif not lectores:
        sug = 'teclado_o_driver'
    return lineas, sug


# ───────────────────────── ERP (Supabase) ─────────────────────────
import json
import urllib.request
import urllib.parse
import urllib.error
from datetime import datetime, timezone

SB_URL = 'https://vbdpackixppvnujcwrog.supabase.co'
SB_KEY = 'sb_publishable_VeOTdYTzIouJSc3l-FPV-Q_-AYHAWw2'  # llave pública (la misma que usa la página)
ERP = 'https://activos.gfmexico.mx/'
CAMPOS = ('id,codigo,qr,descripcion,serie,numero_economico,estatus,empresa,categoria,marca,modelo,'
          'ubicacion,responsable,responsable_puesto,placa,nfc_uid')
ESTATUS = {'disponible': 'Disponible', 'asignado': 'Asignado', 'mantenimiento': 'En mantenimiento',
           'baja': 'Baja', 'prestado': 'Prestado', 'extraviado': 'Extraviado'}


def url_qr(qr):
    return f'{ERP}#/q/{qr}'


def formas_nfc(uid):
    """Las formas en que pudo quedar ligado el mismo chip (igual que en el ERP)."""
    s = ''.join(ch for ch in uid.upper() if ch.isalnum())
    out = [s]
    if s and all(c in '0123456789ABCDEF' for c in s) and len(s) % 2 == 0:
        inv = ''.join(reversed([s[i:i + 2] for i in range(0, len(s), 2)]))
        out.append(inv)
        for h in (s, inv):
            d = str(int(h, 16))
            out += [d, d.rjust(10, '0')]
    return list(dict.fromkeys(out))


def tipo_de(con):
    """Tipo de chip según el ATR del lector PC/SC: ('NTAG / Ultralight', True) o ('MIFARE Classic 1K', False)."""
    try:
        atr = con.getATR()
        if len(atr) >= 15 and atr[0] == 0x3B and atr[5] == 0x4F:
            nombre = {(0, 1): 'MIFARE Classic 1K', (0, 2): 'MIFARE Classic 4K', (0, 3): 'NTAG / Ultralight',
                      (0, 0x26): 'MIFARE Mini', (0, 0x3A): 'Ultralight C'}.get((atr[13], atr[14]))
            if nombre:
                return nombre, 'Classic' not in nombre and 'Mini' not in nombre
        return 'desconocido (' + ' '.join(f'{b:02X}' for b in atr) + ')', None
    except Exception:
        return 'desconocido', None


def ndef_qr(con):
    """Si el sticker ya tiene grabado el enlace de un activo, regresa su código QR."""
    try:
        datos = []
        for p in range(4, 4 + 4 * 6, 4):
            datos += leer_paginas(con, p)
        i = 0
        while i < len(datos) and datos[i] != 0x03:
            if datos[i] in (0x00,):
                i += 1
                continue
            if datos[i] == 0xFE:
                return None
            i += 2 + datos[i + 1]
        if i >= len(datos):
            return None
        reg = datos[i + 2:i + 2 + datos[i + 1]]
        if len(reg) < 5 or reg[3] != 0x55:
            return None
        pref = {0x04: 'https://', 0x03: 'http://'}.get(reg[4], '')
        url = pref + bytes(reg[5:4 + reg[2]]).decode('utf-8', 'replace')
        return url.split('#/q/', 1)[1].split('?')[0] if '#/q/' in url else None
    except Exception:
        return None


class ErrorERP(Exception):
    pass


class Sesion:
    ARCHIVO = os.path.join(AQUI, 'sesion.json')

    def __init__(self):
        self.token = self.refresh = None
        self.vence = 0
        self.uid = self.nombre = None
        self.lock = threading.Lock()

    @property
    def activa(self):
        return bool(self.token)

    def _http(self, metodo, ruta, cuerpo=None, token=None, extra=None):
        h = {'apikey': SB_KEY, 'Content-Type': 'application/json'}
        if token:
            h['Authorization'] = 'Bearer ' + token
        if extra:
            h.update(extra)
        data = json.dumps(cuerpo).encode() if cuerpo is not None else None
        req = urllib.request.Request(SB_URL + ruta, data=data, method=metodo, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                txt = r.read().decode('utf-8')
                return r.status, (json.loads(txt) if txt else None)
        except urllib.error.HTTPError as e:
            txt = e.read().decode('utf-8', 'replace')
            try:
                return e.code, json.loads(txt)
            except Exception:
                return e.code, txt
        except Exception as e:
            raise ErrorERP(f'Sin conexión con el ERP ({e})')

    def _tomar(self, j):
        self.token, self.refresh = j['access_token'], j['refresh_token']
        self.vence = time.time() + int(j.get('expires_in', 3600)) - 120
        self.uid = j.get('user', {}).get('id')
        try:
            with open(self.ARCHIVO, 'w', encoding='utf-8') as f:
                json.dump({'refresh_token': self.refresh}, f)
        except Exception:
            pass
        st, p = self._http('GET', f'/rest/v1/perfiles?select=nombre,usuario&id=eq.{self.uid}', token=self.token)
        if st == 200 and p:
            self.nombre = p[0].get('usuario') or p[0].get('nombre')

    def entrar(self, usuario, contrasena):
        u = usuario.strip()
        if '@' not in u:
            st, correo = self._http('POST', '/rest/v1/rpc/correo_de_usuario', {'p_usuario': u})
            if st != 200 or not correo:
                raise ErrorERP('Usuario o contraseña incorrectos.')
            u = correo
        st, j = self._http('POST', '/auth/v1/token?grant_type=password', {'email': u, 'password': contrasena})
        if st != 200:
            raise ErrorERP('Usuario o contraseña incorrectos.')
        self._tomar(j)

    def reanudar(self):
        try:
            with open(self.ARCHIVO, encoding='utf-8') as f:
                self.refresh = json.load(f).get('refresh_token')
        except Exception:
            return False
        return self._refrescar()

    def _refrescar(self):
        if not self.refresh:
            return False
        st, j = self._http('POST', '/auth/v1/token?grant_type=refresh_token', {'refresh_token': self.refresh})
        if st != 200:
            self.salir()
            return False
        self._tomar(j)
        return True

    def salir(self):
        self.token = self.refresh = self.uid = self.nombre = None
        try:
            os.remove(self.ARCHIVO)
        except Exception:
            pass

    def pedir(self, metodo, ruta, cuerpo=None, extra=None):
        with self.lock:
            if not self.token:
                raise ErrorERP('Inicia sesión con tu usuario del ERP.')
            if time.time() > self.vence:
                self._refrescar()
            st, j = self._http(metodo, ruta, cuerpo, self.token, extra)
            if st == 401 and self._refrescar():
                st, j = self._http(metodo, ruta, cuerpo, self.token, extra)
        if st >= 400:
            msg = j.get('message') if isinstance(j, dict) else str(j)
            raise ErrorERP('El ERP no lo permitió: ' + (msg or str(st)))
        return j

    # consultas
    def activo_por_uid(self, uid):
        lista = ','.join(formas_nfc(uid))
        r = self.pedir('GET', f'/rest/v1/v_activos?select={CAMPOS}&nfc_uid=in.({lista})&limit=1')
        return r[0] if r else None

    def activo_por_qr(self, qr):
        r = self.pedir('GET', f'/rest/v1/v_activos?select={CAMPOS}&qr=eq.{urllib.parse.quote(qr)}&limit=1')
        return r[0] if r else None

    def grabados(self, ids):
        if not ids:
            return {}
        r = self.pedir('GET', '/rest/v1/activos?select=id,nfc_grabado_at&id=in.(' + ','.join(ids) + ')')
        return {x['id']: x['nfc_grabado_at'] for x in r}

    def catalogos(self):
        """Empresas y empleados activos para los filtros."""
        emp = self.pedir('GET', '/rest/v1/empresas?select=id,nombre,nombre_corto&order=nombre')
        emp = [e for e in emp if 'grupo empresarial firme' not in (e.get('nombre') or '').lower()]
        gente = self.pedir('GET', '/rest/v1/empleados?select=id,nombres,apellidos,empresa_id,puesto'
                                  '&activo=eq.true&order=nombres&limit=5000')
        return emp, gente

    def buscar(self, texto, solo_pendientes, empresa_id=None, empleado_id=None):
        t = ''.join(ch for ch in texto.strip() if ch not in ',()*"\\')
        q = f'/rest/v1/v_activos?select={CAMPOS}&estatus=neq.baja&order=codigo&limit=500'
        if empresa_id:
            q += f'&empresa_id=eq.{empresa_id}'
        if empleado_id == 'NINGUNO':
            q += '&responsable_id=is.null'
        elif empleado_id:
            q += f'&responsable_id=eq.{empleado_id}'
        palabras = t.split()
        if palabras:
            # cada palabra debe aparecer en algún campo (así "enrique ortega" encuentra "ENRIQUE ORTEGA GONZALEZ")
            grupos = []
            for w in palabras[:6]:
                pat = urllib.parse.quote(f'*{w}*')
                grupos.append('or(' + ','.join(f'{c}.ilike.{pat}' for c in
                                              ('codigo', 'descripcion', 'numero_economico', 'serie', 'responsable', 'placa')) + ')')
            q += '&and=(' + ','.join(grupos) + ')'
        filas = self.pedir('GET', q)
        g = self.grabados([f['id'] for f in filas])
        for f in filas:
            f['nfc_grabado_at'] = g.get(f['id'])
        if solo_pendientes:
            filas = [f for f in filas if not f['nfc_uid'] or not f['nfc_grabado_at']]
        return filas

    def ligar(self, activo_id, uid):
        r = self.pedir('PATCH', f'/rest/v1/activos?id=eq.{activo_id}',
                       {'nfc_uid': uid, 'nfc_grabado_at': datetime.now(timezone.utc).isoformat()},
                       {'Prefer': 'return=representation'})
        if not r:
            raise ErrorERP('No tienes permiso para modificar este activo.')


# ───────────────────────── Ventana ─────────────────────────
class App:
    def __init__(self, root):
        self.root = root
        self.q = queue.Queue()
        self.sesion = Sesion()
        self.solo_leer = tk.BooleanVar(value=False)
        self.teclear_nav = tk.BooleanVar(value=True)
        self.solo_pend = tk.BooleanVar(value=True)
        self.siguiente_auto = tk.BooleanVar(value=True)
        self.lector = None
        self.ya_grabado = None
        self.seq_usada = self.seq_visto = None
        self.seq_hora = 0.0
        self.diag_hecho = False
        self.inicio = time.time()
        self.enfocado = True
        self.pestana = 'leer'
        self.objetivo = None   # activo elegido en "Escribir"
        self.filas = {}
        self.ultimo_activo = None

        root.title(APP)
        root.geometry('840x720')
        root.minsize(600, 600)
        root.configure(bg=FONDO)
        try:
            root.iconbitmap(os.path.join(AQUI, 'estacion_nfc.ico'))
        except Exception:
            pass
        st = ttk.Style()
        try:
            st.theme_use('vista' if os.name == 'nt' else 'clam')
        except Exception:
            pass
        st.configure('TNotebook', background=FONDO)
        st.configure('TNotebook.Tab', padding=(16, 6), font=('Segoe UI', 10))

        cab = tk.Frame(root, bg=NAVY)
        cab.pack(fill='x')
        izq = tk.Frame(cab, bg=NAVY)
        izq.pack(side='left', fill='x', expand=True)
        tk.Label(izq, text='Estación NFC', bg=NAVY, fg='white', font=('Segoe UI Semibold', 18)).pack(anchor='w', padx=18, pady=(12, 0))
        tk.Label(izq, text='Sistema de activos · Grupo Firme · Departamento de TICS', bg=NAVY, fg='#BFD3F2',
                 font=('Segoe UI', 10)).pack(anchor='w', padx=18, pady=(0, 10))
        self.caja_sesion = tk.Frame(cab, bg=NAVY)
        self.caja_sesion.pack(side='right', padx=14)
        tk.Frame(root, bg=TURQ, height=4).pack(fill='x')

        cuerpo = tk.Frame(root, bg=FONDO)
        cuerpo.pack(fill='both', expand=True, padx=16, pady=12)

        est = tk.Frame(cuerpo, bg='white', highlightbackground='#D9E2EE', highlightthickness=1)
        est.pack(fill='x')
        self.punto = tk.Canvas(est, width=18, height=18, bg='white', highlightthickness=0)
        self.punto.pack(side='left', padx=(14, 8), pady=12)
        self.dot = self.punto.create_oval(2, 2, 16, 16, fill='#F2A93B', outline='')
        caja = tk.Frame(est, bg='white')
        caja.pack(side='left', fill='x', expand=True, pady=6)
        self.lbl_estado = tk.Label(caja, text='Buscando el lector USB…', bg='white', fg=TEXTO,
                                   font=('Segoe UI Semibold', 12), anchor='w')
        self.lbl_estado.pack(fill='x')
        self.lbl_enlace = tk.Label(caja, text='', bg='white', fg=GRIS, font=('Segoe UI', 9), anchor='w',
                                   justify='left', wraplength=600)
        self.lbl_enlace.pack(fill='x')

        self.nb = ttk.Notebook(cuerpo)
        self.nb.pack(fill='both', expand=True, pady=(10, 0))
        self.tab_leer = tk.Frame(self.nb, bg=FONDO)
        self.tab_escr = tk.Frame(self.nb, bg=FONDO)
        self.tab_diag = tk.Frame(self.nb, bg=FONDO)
        self.nb.add(self.tab_leer, text='  Leer  ')
        self.nb.add(self.tab_escr, text='  Escribir  ')
        self.nb.add(self.tab_diag, text='  Registro y diagnóstico  ')
        self.nb.bind('<<NotebookTabChanged>>', self.cambio_pestana)

        self.armar_leer()
        self.armar_escribir()
        self.armar_diag()
        self.pintar_sesion()

        self.escribir('Estación NFC lista. Conecta el lector y acerca un sticker.', 'info')
        if FALTA:
            self.escribir(f'✗ Faltan componentes ({FALTA}). Vuelve a ejecutar el instalador.', 'mal')
            self.estado('Faltan componentes: reinstala', '#C0392B')
        else:
            self.teclado = Controller()
            self.ya_grabado = enlace_copiado()
            self.seq_usada = secuencia()
            threading.Thread(target=self.bucle, daemon=True).start()
        threading.Thread(target=self.reanudar, daemon=True).start()
        root.after(150, self.procesar)
        root.after(1000, self.revisar_enlace)

    # ── armado de pestañas
    def armar_leer(self):
        f = self.tab_leer
        tk.Label(f, text='Acerca un sticker al lector para ver de qué activo es.', bg=FONDO, fg=GRIS,
                 font=('Segoe UI', 10)).pack(anchor='w', padx=4, pady=(10, 6))
        self.tarjeta = tk.Frame(f, bg='white', highlightbackground='#D9E2EE', highlightthickness=1)
        self.tarjeta.pack(fill='both', expand=True, padx=2)
        self.t_titulo = tk.Label(self.tarjeta, text='Sin lectura todavía', bg='white', fg=NAVY,
                                 font=('Segoe UI Semibold', 16), anchor='w', justify='left', wraplength=660)
        self.t_titulo.pack(fill='x', padx=16, pady=(14, 0))
        self.t_sub = tk.Label(self.tarjeta, text='', bg='white', fg=GRIS, font=('Segoe UI', 10), anchor='w',
                              justify='left', wraplength=660)
        self.t_sub.pack(fill='x', padx=16)
        tk.Frame(self.tarjeta, bg='#E6ECF4', height=1).pack(fill='x', padx=16, pady=10)
        self.grid = tk.Frame(self.tarjeta, bg='white')
        self.grid.pack(fill='x', padx=16)
        self.campos = {}
        etiquetas = [('estatus', 'Estatus'), ('empresa', 'Empresa'), ('responsable', 'Responsable'),
                     ('ubicacion', 'Ubicación'), ('marca', 'Marca / modelo'), ('serie', 'Serie'),
                     ('numero_economico', 'Núm. económico'), ('placa', 'Placa'), ('categoria', 'Categoría'),
                     ('nfc', 'Sticker NFC'), ('celular', 'Lo abre un celular / iPhone')]
        for i, (k, t) in enumerate(etiquetas):
            r, c = divmod(i, 2)
            cel = tk.Frame(self.grid, bg='white')
            cel.grid(row=r, column=c, sticky='nw', padx=(0, 24), pady=4)
            tk.Label(cel, text=t.upper(), bg='white', fg=GRIS, font=('Segoe UI', 8)).pack(anchor='w')
            v = tk.Label(cel, text='—', bg='white', fg=TEXTO, font=('Segoe UI', 11), anchor='w', justify='left',
                         wraplength=300)
            v.pack(anchor='w')
            self.campos[k] = v
        self.grid.columnconfigure(0, weight=1)
        self.grid.columnconfigure(1, weight=1)
        b = tk.Frame(self.tarjeta, bg='white')
        b.pack(fill='x', padx=16, pady=14)
        self.b_ficha = ttk.Button(b, text='Abrir ficha en el ERP', command=self.abrir_ficha, state='disabled')
        self.b_ficha.pack(side='left')
        self.b_regrabar = ttk.Button(b, text='Volver a grabar este sticker', command=self.regrabar, state='disabled')
        self.b_regrabar.pack(side='left', padx=6)
        op = tk.Frame(f, bg=FONDO)
        op.pack(fill='x', pady=(8, 0))
        tk.Checkbutton(op, text='Si estoy en el navegador, escribir el número en el campo del ERP (Escanear / Ligar NFC)',
                       variable=self.teclear_nav, bg=FONDO, font=('Segoe UI', 9), anchor='w').pack(anchor='w')
        tk.Checkbutton(op, text='Solo leer (nunca grabar stickers)', variable=self.solo_leer, bg=FONDO,
                       font=('Segoe UI', 9), anchor='w').pack(anchor='w')

    def armar_escribir(self):
        f = self.tab_escr
        tk.Label(f, text='Elige el activo, acerca el sticker y se graba con su información y queda ligado en el ERP.',
                 bg=FONDO, fg=GRIS, font=('Segoe UI', 10), wraplength=700, justify='left').pack(anchor='w', padx=4, pady=(10, 6))
        bus = tk.Frame(f, bg=FONDO)
        bus.pack(fill='x')
        self.e_buscar = ttk.Entry(bus, font=('Segoe UI', 10))
        self.e_buscar.pack(side='left', fill='x', expand=True)
        self.e_buscar.bind('<Return>', lambda _e: self.buscar())
        ttk.Button(bus, text='Buscar', command=self.buscar).pack(side='left', padx=6)
        tk.Checkbutton(bus, text='Solo sin sticker grabado', variable=self.solo_pend, bg=FONDO, font=('Segoe UI', 9),
                       command=self.buscar).pack(side='left')
        tk.Label(f, text='Busca por código, número económico, descripción, serie, placa o responsable.', bg=FONDO,
                 fg=GRIS, font=('Segoe UI', 8)).pack(anchor='w', padx=2, pady=(2, 4))
        fil = tk.Frame(f, bg=FONDO)
        fil.pack(fill='x', pady=(0, 6))
        tk.Label(fil, text='Empresa', bg=FONDO, fg=TEXTO, font=('Segoe UI', 9)).pack(side='left')
        self.c_empresa = ttk.Combobox(fil, state='readonly', width=24, values=['Todas'])
        self.c_empresa.set('Todas')
        self.c_empresa.pack(side='left', padx=(4, 14))
        self.c_empresa.bind('<<ComboboxSelected>>', self.cambio_empresa)
        tk.Label(fil, text='Empleado', bg=FONDO, fg=TEXTO, font=('Segoe UI', 9)).pack(side='left')
        self.c_empleado = ttk.Combobox(fil, width=28, values=['Todos'])
        self.c_empleado.set('Todos')
        self.c_empleado.pack(side='left', padx=4, fill='x', expand=True)
        self.c_empleado.bind('<<ComboboxSelected>>', lambda _e: self.buscar())
        self.c_empleado.bind('<KeyRelease>', self.teclea_empleado)
        self.c_empleado.bind('<Return>', lambda _e: self.buscar())
        ttk.Button(fil, text='Quitar filtros', command=self.quitar_filtros).pack(side='left', padx=(8, 0))
        self.empresas, self.empleados = {}, []
        marco = tk.Frame(f, bg=FONDO)
        marco.pack(fill='both', expand=True)
        cols = ('codigo', 'descripcion', 'empresa', 'responsable', 'nfc')
        self.tabla = ttk.Treeview(marco, columns=cols, show='headings', selectmode='browse', height=10)
        for c, t, w in (('codigo', 'Código', 110), ('descripcion', 'Activo', 230), ('empresa', 'Empresa', 120),
                        ('responsable', 'Responsable', 150), ('nfc', 'Sticker', 90)):
            self.tabla.heading(c, text=t)
            self.tabla.column(c, width=w, anchor='w', stretch=c in ('descripcion', 'responsable'))
        sb = ttk.Scrollbar(marco, orient='vertical', command=self.tabla.yview)
        self.tabla.configure(yscrollcommand=sb.set)
        self.tabla.pack(side='left', fill='both', expand=True)
        sb.pack(side='left', fill='y')
        self.tabla.bind('<<TreeviewSelect>>', self.elegir)
        self.tabla.tag_configure('listo', foreground='#0E8A5F')
        self.objetivo_lbl = tk.Label(f, text='Elige un activo de la lista.', bg='white', fg=GRIS,
                                     font=('Segoe UI Semibold', 11), anchor='w', justify='left', wraplength=700,
                                     highlightbackground='#D9E2EE', highlightthickness=1, padx=12, pady=10)
        self.objetivo_lbl.pack(fill='x', pady=(8, 0))
        tk.Checkbutton(f, text='Al grabar, pasar al siguiente de la lista', variable=self.siguiente_auto, bg=FONDO,
                       font=('Segoe UI', 9)).pack(anchor='w', pady=(4, 0))

    def armar_diag(self):
        f = self.tab_diag
        bots = tk.Frame(f, bg=FONDO)
        bots.pack(fill='x', pady=8)
        for txt, fn in (('Abrir Etiquetas NFC', lambda: webbrowser.open(ERP_NFC)),
                        ('Diagnóstico', self.diagnostico),
                        ('Reparar servicio', self.reparar),
                        ('Driver del lector', lambda: webbrowser.open(DRIVER_ACS))):
            ttk.Button(bots, text=txt, command=fn).pack(side='left', padx=(0, 6))
        self.log = tk.Text(f, height=12, bg='white', fg=TEXTO, relief='flat', font=('Consolas', 10),
                           highlightbackground='#D9E2EE', highlightthickness=1, wrap='word')
        self.log.pack(fill='both', expand=True)
        self.log.tag_configure('ok', foreground='#0E8A5F')
        self.log.tag_configure('mal', foreground='#C0392B')
        self.log.tag_configure('info', foreground=NAVY)
        prueba = tk.Frame(f, bg=FONDO)
        prueba.pack(fill='x', pady=(8, 0))
        tk.Label(prueba, text='Prueba tipo teclado: haz clic aquí y acerca un sticker →', bg=FONDO, fg=GRIS,
                 font=('Segoe UI', 9)).pack(side='left')
        self.prueba = ttk.Entry(prueba, width=22)
        self.prueba.pack(side='left', padx=6, fill='x', expand=True)
        self.prueba.bind('<Return>', self.prueba_enter)

    # ── sesión del ERP
    def pintar_sesion(self):
        for w in self.caja_sesion.winfo_children():
            w.destroy()
        c = self.caja_sesion
        if self.sesion.activa:
            tk.Label(c, text='Sesión: ' + (self.sesion.nombre or 'ERP'), bg=NAVY, fg='white',
                     font=('Segoe UI', 10)).pack(side='left', padx=(0, 8))
            ttk.Button(c, text='Cerrar sesión', command=self.cerrar_sesion).pack(side='left')
            return
        tk.Label(c, text='Usuario', bg=NAVY, fg='#BFD3F2', font=('Segoe UI', 9)).grid(row=0, column=0, sticky='w')
        tk.Label(c, text='Contraseña', bg=NAVY, fg='#BFD3F2', font=('Segoe UI', 9)).grid(row=0, column=1, sticky='w', padx=(6, 0))
        self.e_usu = ttk.Entry(c, width=14)
        self.e_usu.grid(row=1, column=0)
        self.e_pwd = ttk.Entry(c, width=12, show='•')
        self.e_pwd.grid(row=1, column=1, padx=6)
        self.e_pwd.bind('<Return>', lambda _e: self.entrar())
        ttk.Button(c, text='Entrar al ERP', command=self.entrar).grid(row=1, column=2)

    def entrar(self):
        u, p = self.e_usu.get(), self.e_pwd.get()
        if not u or not p:
            return
        self.e_pwd.delete(0, 'end')

        def tarea():
            try:
                self.sesion.entrar(u, p)
                self.q.put(('sesion', None))
            except ErrorERP as e:
                self.q.put(('aviso', str(e)))
        threading.Thread(target=tarea, daemon=True).start()

    def reanudar(self):
        try:
            if self.sesion.reanudar():
                self.q.put(('sesion', None))
        except ErrorERP:
            pass

    def cerrar_sesion(self):
        self.sesion.salir()
        self.pintar_sesion()
        self.escribir('Sesión del ERP cerrada.', 'info')

    # ── utilidades de interfaz
    def escribir(self, texto, tag=None):
        self.log.insert('end', time.strftime('%H:%M:%S  ') + texto + '\n', tag)
        self.log.see('end')

    def estado(self, texto, color):
        self.lbl_estado.config(text=texto)
        self.punto.itemconfig(self.dot, fill=color)

    def cambio_pestana(self, _e=None):
        i = self.nb.index(self.nb.select())
        self.pestana = ('leer', 'escribir', 'diag')[i]
        if self.pestana == 'escribir' and not self.filas and self.sesion.activa:
            self.buscar()

    def procesar(self):
        try:
            self._procesar()
        except Exception:
            anotar_error()
        self.root.after(150, self.procesar)

    def _procesar(self):
        try:
            self.enfocado = self.root.focus_get() is not None
        except Exception:
            self.enfocado = True
        try:
            while True:
                tipo, dato = self.q.get_nowait()
                if tipo == 'log':
                    self.escribir(*dato)
                elif tipo == 'estado':
                    self.estado(*dato)
                elif tipo == 'diag':
                    self.mostrar_diag(*dato)
                elif tipo == 'ficha':
                    self.mostrar_ficha(*dato)
                elif tipo == 'filas':
                    self.llenar_tabla(dato)
                elif tipo == 'grabado':
                    self.marcar_grabado(*dato)
                elif tipo == 'catalogos':
                    self.poner_catalogos(dato)
                elif tipo == 'sesion':
                    self.cargar_catalogos()
                    self.pintar_sesion()
                    self.escribir(f'✓ Sesión iniciada en el ERP: {self.sesion.nombre or ""}', 'ok')
                    if self.pestana == 'escribir':
                        self.buscar()
                elif tipo == 'aviso':
                    messagebox.showwarning(APP, dato)
                elif tipo == 'objetivo_msg':
                    self.objetivo_lbl.config(text=dato[0], fg=dato[1])
        except queue.Empty:
            pass
        if not FALTA and not self.lector and not self.diag_hecho and time.time() - self.inicio > 6:
            self.diag_hecho = True
            self.escribir('No aparece el lector. Revisando Windows…', 'info')
            self.nb.select(self.tab_diag)
            self.diagnostico()

    # ── Leer
    def mostrar_ficha(self, uid, activo, origen, qr_sticker=None):
        self.ultimo_activo = activo
        self.nb.select(self.tab_leer) if self.pestana != 'escribir' else None
        if not activo:
            self.t_titulo.config(text='Sticker sin activo ligado', fg='#B45309')
            self.t_sub.config(text=f'Número {uid}. ' + (origen or 'Lígalo desde la pestaña Escribir o en el ERP (Ligar NFC).'))
            for v in self.campos.values():
                v.config(text='—')
            self.campos['nfc'].config(text=uid)
            self.campos['celular'].config(text=('NO: sticker MIFARE Classic, el iPhone no lo lee' if qr_sticker == 'CLASSIC' else 'Sí (tiene un enlace grabado)' if qr_sticker else 'No: el sticker está vacío'), fg=TEXTO)
            self.b_ficha.config(state='disabled')
            self.b_regrabar.config(state='disabled')
            return
        self.t_titulo.config(text=f'{activo["codigo"]} · {activo["descripcion"]}', fg=NAVY)
        self.t_sub.config(text=origen or '')
        val = dict(activo)
        val['estatus'] = ESTATUS.get(activo.get('estatus'), activo.get('estatus') or '—')
        val['marca'] = ' '.join(x for x in (activo.get('marca'), activo.get('modelo')) if x) or '—'
        if activo.get('responsable'):
            val['responsable'] = activo['responsable'] + (f' · {activo["responsable_puesto"]}' if activo.get('responsable_puesto') else '')
        val['nfc'] = uid
        if qr_sticker == 'CLASSIC':
            val['celular'] = 'NO: este sticker es MIFARE Classic y el iPhone no lo lee. Usa stickers NTAG213/215.'
        elif not qr_sticker:
            val['celular'] = 'NO: el sticker no tiene el enlace grabado. Pulsa "Volver a grabar este sticker".'
        elif qr_sticker == activo.get('qr'):
            val['celular'] = 'Sí: el enlace está grabado y abre esta ficha.'
        else:
            val['celular'] = 'NO: tiene grabado el enlace de OTRO activo. Pulsa "Volver a grabar este sticker".'
        for k, v in self.campos.items():
            v.config(text=str(val.get(k) or '—'), fg=('#C0392B' if k == 'celular' and val['celular'].startswith('NO') else '#0E8A5F' if k == 'celular' else TEXTO))
        self.b_ficha.config(state='normal')
        self.b_regrabar.config(state='normal' if activo.get('qr') else 'disabled')

    def abrir_ficha(self):
        a = self.ultimo_activo
        if a:
            webbrowser.open(f'{ERP}#/activos/{a["id"]}')

    def regrabar(self):
        a = self.ultimo_activo
        if not a:
            return
        self.poner_objetivo(a)
        self.nb.select(self.tab_escr)

    # ── Escribir
    # ── filtros empresa / empleado
    def cargar_catalogos(self):
        def tarea():
            try:
                self.q.put(('catalogos', self.sesion.catalogos()))
            except ErrorERP as e:
                self.reg(f'✗ No se cargaron empresas/empleados: {e}', 'mal')
        threading.Thread(target=tarea, daemon=True).start()

    def poner_catalogos(self, datos):
        emp, gente = datos
        self.empresas = {(e.get('nombre') or e.get('nombre_corto')): e['id'] for e in emp}
        self.c_empresa['values'] = ['Todas'] + list(self.empresas)
        self.empleados = [(' '.join(' '.join(x for x in (g.get('nombres'), g.get('apellidos')) if x).split())
                           + (f' · {" ".join(g["puesto"].split())}' if (g.get('puesto') or '').strip() else ''), g['id'], g.get('empresa_id')) for g in gente]
        self.lista_empleados()

    def lista_empleados(self, texto=''):
        emp_id = self.empresas.get(self.c_empresa.get())
        ps = texto.lower().split()
        nombres = [n for n, _i, e in self.empleados if (not emp_id or e == emp_id) and all(w in n.lower() for w in ps)]
        self.c_empleado['values'] = ['Todos', '(Sin responsable)'] + nombres[:400]

    def cambio_empresa(self, _e=None):
        self.c_empleado.set('Todos')
        self.lista_empleados()
        self.buscar()

    def teclea_empleado(self, e):
        if e.keysym in ('Return', 'Up', 'Down', 'Escape', 'Tab'):
            return
        self.lista_empleados(self.c_empleado.get())

    def quitar_filtros(self):
        self.c_empresa.set('Todas')
        self.c_empleado.set('Todos')
        self.e_buscar.delete(0, 'end')
        self.lista_empleados()
        self.buscar()

    def filtro_empleado(self):
        v = ' '.join(self.c_empleado.get().split())
        if v in ('', 'Todos'):
            return None
        if v == '(Sin responsable)':
            return 'NINGUNO'
        for n, i, _e in self.empleados:
            if ' '.join(n.split()) == v:
                return i
        # si escribió parte del nombre y solo coincide una persona, se toma esa
        ps = v.lower().split()
        cand = [i for n, i, _e in self.empleados if all(w in n.lower() for w in ps)]
        if len(cand) == 1:
            return cand[0]
        return False  # texto escrito que no coincide con nadie

    def buscar(self):
        if not self.sesion.activa:
            self.objetivo_lbl.config(text='Inicia sesión arriba con tu usuario del ERP para ver los activos.', fg='#B45309')
            return
        texto, pend = self.e_buscar.get(), self.solo_pend.get()
        empresa_id = self.empresas.get(self.c_empresa.get())
        empleado_id = self.filtro_empleado()
        if empleado_id is False:
            self.objetivo_lbl.config(text='Elige el empleado de la lista (escribe parte de su nombre y selecciónalo).', fg='#B45309')
            return

        def tarea():
            try:
                self.q.put(('filas', self.sesion.buscar(texto, pend, empresa_id, empleado_id)))
            except ErrorERP as e:
                self.q.put(('objetivo_msg', (str(e), '#C0392B')))
        threading.Thread(target=tarea, daemon=True).start()

    def llenar_tabla(self, filas):
        self.tabla.delete(*self.tabla.get_children())
        self.filas = {}
        for f in filas:
            nfc = 'Grabado' if f.get('nfc_uid') and f.get('nfc_grabado_at') else ('Ligado' if f.get('nfc_uid') else '—')
            self.tabla.insert('', 'end', iid=f['id'], values=(f['codigo'], f['descripcion'], f.get('empresa') or '',
                                                            f.get('responsable') or '', nfc))
            self.filas[f['id']] = f
        if not filas:
            self.objetivo = None
            self.objetivo_lbl.config(text='No hay activos con esa búsqueda.', fg=GRIS)
        elif not self.objetivo or self.objetivo['id'] not in self.filas:
            self.objetivo = None
            self.objetivo_lbl.config(text=f'{len(filas)} activo(s){" (se muestran los primeros 500; usa los filtros)" if len(filas) >= 500 else ""}. Elige uno de la lista.', fg=GRIS)

    def elegir(self, _e=None):
        sel = self.tabla.selection()
        if sel and sel[0] in self.filas:
            self.poner_objetivo(self.filas[sel[0]])

    def poner_objetivo(self, a):
        if not a.get('qr'):
            self.objetivo_lbl.config(text=f'{a["codigo"]} no tiene código QR en el ERP; no se puede grabar.', fg='#C0392B')
            return
        self.objetivo = a
        self.objetivo_lbl.config(text=f'► Acerca el sticker para grabar:  {a["codigo"]} · {a["descripcion"]}'
                                      + (f'  (responsable: {a["responsable"]})' if a.get('responsable') else ''), fg=TURQ)

    def marcar_grabado(self, activo_id, uid):
        f = self.filas.get(activo_id)
        if f:
            f['nfc_uid'], f['nfc_grabado_at'] = uid, 'ahora'
            vals = list(self.tabla.item(activo_id, 'values'))
            vals[4] = 'Grabado'
            self.tabla.item(activo_id, values=vals, tags=('listo',))
        cod = f['codigo'] if f else (self.objetivo or {}).get('codigo', '')
        self.objetivo = None
        self.objetivo_lbl.config(text=f'✓ {cod} quedó grabado con el sticker {uid} y ligado en el ERP.', fg='#0E8A5F')
        if self.siguiente_auto.get() and activo_id in self.filas:
            hijos = list(self.tabla.get_children())
            i = hijos.index(activo_id)
            for nxt in hijos[i + 1:]:
                if self.tabla.item(nxt, 'values')[4] != 'Grabado':
                    self.tabla.selection_set(nxt)
                    self.tabla.see(nxt)
                    self.root.after(1200, lambda n=nxt: self.poner_objetivo(self.filas[n]))
                    break

    # ── enlace copiado en el ERP (botón "Ligar NFC" / "Copiar")
    def pendiente(self):
        if self.solo_leer.get():
            return None, False
        url = enlace_copiado()
        if not url:
            return None, False
        seq = secuencia()
        if seq is None:
            return (url if url != self.ya_grabado else None), False
        if seq == self.seq_usada:
            return None, False
        if seq != self.seq_visto:
            self.seq_visto, self.seq_hora = seq, time.time()
        if time.time() - self.seq_hora > VIGENCIA:
            return None, True
        return url, False

    def revisar_enlace(self):
        if not FALTA:
            url, vencido = self.pendiente()
            if self.pestana == 'escribir' and self.objetivo and not self.solo_leer.get():
                self.lbl_enlace.config(text=f'Siguiente sticker se GRABA con {self.objetivo["codigo"]}.', fg=TURQ)
            elif url:
                self.lbl_enlace.config(text='Siguiente sticker se GRABA con el activo abierto en el ERP: ' + url, fg=TURQ)
            elif vencido:
                self.lbl_enlace.config(text='El enlace copiado ya venció (3 min). Vuelve a pulsar "Ligar NFC" en el ERP.', fg='#C0392B')
            elif self.solo_leer.get():
                self.lbl_enlace.config(text='Solo lectura: los stickers no se modifican.', fg=GRIS)
            else:
                self.lbl_enlace.config(text='Leer: acerca un sticker.  Grabar: pestaña Escribir, o "Ligar NFC" en el activo del ERP.', fg=GRIS)
        self.root.after(1000, self.revisar_enlace)

    def prueba_enter(self, _e=None):
        t = self.prueba.get().strip()
        self.prueba.delete(0, 'end')
        if not t:
            return
        if self.lector:
            self.escribir(f'Prueba recibida: {t}', 'info')
        else:
            self.escribir(f'✓ Tu lector escribe como TECLADO (leyó {t}).', 'ok')

    # ── diagnóstico
    def diagnostico(self):
        self.escribir('Revisando servicio de tarjetas y drivers de Windows…', 'info')
        hay = bool(self.lector)
        threading.Thread(target=lambda: self.q.put(('diag', diagnosticar(hay))), daemon=True).start()

    def mostrar_diag(self, lineas, sug):
        for l in lineas:
            self.escribir(l, 'ok' if l.startswith('✓') else 'mal' if l.startswith('✗') else None)
        if sug == 'driver':
            self.escribir('→ Pulsa "Driver del lector", instala el "PC/SC Driver Installer" y desconecta/conecta el lector.', 'info')
        elif sug == 'servicio':
            self.escribir('→ Pulsa "Reparar servicio", acepta el aviso de Windows y desconecta/conecta el lector.', 'info')
        elif sug == 'teclado_o_driver':
            self.escribir('→ Conecta el lector directo a un puerto USB de la PC (sin hub) y revisa que prenda su luz.', 'info')
        elif os.name == 'nt' and lineas and not sug:
            self.escribir('✓ Todo en orden en Windows.', 'ok')

    def reparar(self):
        if os.name != 'nt':
            return
        cmd = ('Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList '
               f"'-NoProfile -Command \"{PS_REPARAR}\"'")
        try:
            subprocess.Popen(['powershell', '-NoProfile', '-Command', cmd], creationflags=SIN_VENTANA)
            self.escribir('Se pidió permiso a Windows para encender el servicio. Acepta el aviso.', 'info')
        except Exception as e:
            self.escribir(f'✗ No se pudo: {e}', 'mal')

    # ── lector (hilo aparte)
    def teclear(self, texto):
        if not self.teclear_nav.get() or self.enfocado:
            return  # solo se escribe en el navegador, nunca dentro de esta ventana
        time.sleep(0.15)
        self.teclado.type(texto)
        self.teclado.press(Key.enter)
        self.teclado.release(Key.enter)

    def reg(self, texto, tag=None):
        self.q.put(('log', (texto, tag)))

    def atender(self, con, uid):
        # 1) Pestaña Escribir con un activo elegido
        obj = self.objetivo if (self.pestana == 'escribir' and not self.solo_leer.get()) else None
        if obj:
            try:
                otro = self.sesion.activo_por_uid(uid)
                if otro and otro['id'] != obj['id']:
                    msg = f'✗ Ese sticker ya está ligado a {otro["codigo"]} · {otro["descripcion"]}. Usa otro sticker.'
                    self.reg(msg, 'mal')
                    self.q.put(('objetivo_msg', (msg, '#C0392B')))
                    return
                grabar(con, url_qr(obj['qr']))
                self.sesion.ligar(obj['id'], uid)
                self.reg(f'✓ GRABADO y ligado {uid} → {obj["codigo"]}', 'ok')
                self.q.put(('grabado', (obj['id'], uid)))
            except Exception as e:
                self.reg(f'✗ No se pudo grabar {uid}: {e}', 'mal')
                self.q.put(('objetivo_msg', (f'✗ No se pudo grabar: {e}. Vuelve a acercarlo.', '#C0392B')))
            return
        # 2) Enlace copiado desde el ERP ("Ligar NFC" en el activo, o Copiar en Etiquetas NFC)
        url, _ = self.pendiente()
        if url and not self.enfocado:
            try:
                grabar(con, url)
                self.ya_grabado = url
                self.seq_usada = secuencia()
                self.reg(f'✓ GRABADO {uid} → {url}', 'ok')
                if self.enfocado:
                    self.reg('  (vuelve al navegador para que el ERP lo ligue: acércalo otra vez con el cursor en el campo)', 'info')
                self.teclear(uid + '#G')
                return
            except Exception as e:
                self.reg(f'✗ No se pudo grabar {uid}: {e}', 'mal')
        # 3) Leer
        tipo, sirve_iphone = tipo_de(con)
        self.reg(f'• Leído {uid}  · sticker {tipo}' + ('  (el iPhone NO lee este tipo)' if sirve_iphone is False else ''))
        self.teclear(uid)
        if self.sesion.activa:
            qr = ndef_qr(con)
            try:
                a = self.sesion.activo_por_uid(uid)
                origen = 'Ligado en el ERP.'
                if not a:
                    if qr:
                        a = self.sesion.activo_por_qr(qr)
                        origen = 'Encontrado por el enlace grabado en el sticker (este número aún no está ligado en el ERP).'
                if sirve_iphone is False:
                    qr = 'CLASSIC'
                self.q.put(('ficha', (uid, a, origen if a else None, qr)))
            except ErrorERP as e:
                self.q.put(('ficha', (uid, None, str(e))))
        else:
            self.q.put(('ficha', (uid, None, 'Inicia sesión arriba con tu usuario del ERP para ver la información del activo.')))

    def bucle(self):
        ultimo, error_prev = None, None
        while True:
            try:
                lista = readers()
            except Exception as e:
                lista = []
                if str(e) != error_prev:
                    error_prev = str(e)
                    self.reg(f'✗ Windows no responde al lector: {e}', 'mal')
            if not lista:
                if self.lector:
                    self.reg('Lector desconectado.', 'mal')
                self.lector = None
                self.q.put(('estado', ('Lector no detectado — conecta el lector USB', '#F2A93B')))
                time.sleep(1)
                continue
            nombre = str(lista[0])
            if self.lector != nombre:
                self.lector = nombre
                self.reg(f'✓ Lector conectado: {nombre}', 'ok')
                self.q.put(('estado', (f'Lector listo · {nombre}', '#0E8A5F')))
            con = lista[0].createConnection()
            try:
                con.connect()
            except NoCardException:
                ultimo = None
                time.sleep(0.25)
                continue
            except Exception as e:
                ultimo = None
                m = f'{type(e).__name__}: {e}'
                if m != error_prev:
                    error_prev = m
                    self.reg(f'✗ El lector no pudo abrir el sticker: {m}', 'mal')
                time.sleep(0.5)
                continue
            try:
                uid = uid_de(con)
                if uid != ultimo:
                    ultimo = uid
                    self.atender(con, uid)
            except Exception as e:
                anotar_error()
                self.reg(f'✗ {e}', 'mal')
            finally:
                try:
                    con.disconnect()
                except Exception:
                    pass
            time.sleep(0.3)


def anotar_error():
    import traceback
    try:
        with open(os.path.join(AQUI, 'errores.log'), 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S ') + traceback.format_exc() + '\n')
    except Exception:
        pass


def main():
    root = tk.Tk()
    root.report_callback_exception = lambda *a: anotar_error()
    App(root)
    root.mainloop()


if __name__ == '__main__':
    main()
