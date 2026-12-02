#!/usr/bin/env python3
"""Materialize CI-only dependencies; never produces a production release.

Rights-pending media/vendor files are absent from Git. Already published files
are read anonymously and verified by size and SHA-256. Unpublished decorative
assets use explicit synthetic fixtures in CI; private releases MUST overlay the
original assets and server settings and verify their original SHA-256 values.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import json
import os
from pathlib import Path, PurePosixPath
import random
import struct
import sys
import time
import threading
import urllib.parse
import zlib

connections=threading.local()


class PublishedDependencyNotFound(ValueError):
    """Only a checked published URL returning HTTP 404 permits a legacy URL."""


def published_bytes(entry):
    url=entry['url']
    for redirect in range(4):
        parts=urllib.parse.urlsplit(url)
        if parts.scheme!='https' or parts.netloc!='katakatalab.com' or parts.query or parts.fragment:
            raise ValueError('Only anonymous published site dependencies are allowed')
        if not getattr(connections,'https',None):
            connections.https=http.client.HTTPSConnection('katakatalab.com',timeout=20)
        connection=connections.https
        connection.request('GET',parts.path or '/',headers={'User-Agent':'public-source-ci','Cache-Control':'no-cache'})
        response=connection.getresponse()
        if response.status in (301,302,303,307,308):
            location=response.getheader('Location');response.read()
            if not location:raise ValueError('Missing published dependency redirect')
            url=urllib.parse.urljoin(url,location);continue
        if response.status in (408,429,500,502,503,504):
            response.read();raise OSError('Temporary published site HTTP '+str(response.status))
        if response.status==404:
            response.read();raise PublishedDependencyNotFound('Published dependency HTTP 404: '+entry['path'])
        if response.status!=200:
            response.read();raise ValueError('Published dependency HTTP '+str(response.status)+': '+entry['path'])
        # read(上限) は、Content-Length に達する前の EOF でも短い本文を返す。
        declared_length = response.length
        limit = entry['bytes'] + 1
        data = response.read(limit)
        if declared_length is not None and len(data) < min(declared_length, limit):
            raise http.client.IncompleteRead(data, declared_length - len(data))
        return data
    raise ValueError('Too many published dependency redirects')


def safe_target(root, name):
    parts=PurePosixPath(name).parts
    if not parts or name.startswith('/') or '\\' in name or any(p in ('.','..') for p in parts):
        raise ValueError('Unsafe dependency path')
    target=root.joinpath(*parts)
    if not target.resolve().is_relative_to(root.resolve()):raise ValueError('Dependency escapes root')
    if any(p.is_symlink() for p in [target,*target.parents] if p!=root.parent):raise ValueError('Symlink in dependency path')
    return target


def fixture_bytes(spec):
    w,h=spec['width'],spec['height']
    if not 0<w<=4096 or not 0<h<=4096:raise ValueError('Invalid fixture dimensions')
    if spec['format']=='svg':
        return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><title>CI fixture</title><rect width="{w}" height="{h}" fill="#eeeeee"/></svg>'.encode()
    def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
    pixels=(b'\0'+b'\xee\xee\xee'*w)*h
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b'')


def materialize(root,entry,reuse_root=None):
    target=safe_target(root,entry['path'])
    if entry.get('ci_fixture'):
        data=fixture_bytes(entry['ci_fixture'])
    elif target.exists() and hashlib.sha256(target.read_bytes()).hexdigest()==entry['sha256']:
        return
    else:
        data=None
        # 同じジョブで準備済みの別checkoutだけを再利用する。比較元の契約で再照合し、
        # 異なる版・破損・欠損は従来どおり匿名取得する。run間のキャッシュは作らない。
        if reuse_root is not None:
            source=safe_target(reuse_root,entry['path'])
            if source.is_file():
                candidate=source.read_bytes()
                if len(candidate)==entry['bytes'] and hashlib.sha256(candidate).hexdigest()==entry['sha256']:
                    data=candidate
        if data is None:
            for attempt in range(5):
                try:
                    try:
                        data=published_bytes(entry)
                    except PublishedDependencyNotFound:
                        # 配信前だけ存在しない原本保存URLは、明示された旧URLへ戻れる。
                        # 改変・他のHTTP失敗・取得境界違反では切り替えず、同じ原本契約を守る。
                        if not entry.get('fallback_url'):
                            raise
                        data=published_bytes({**entry, 'url':entry['fallback_url']})
                    break
                except (OSError,http.client.HTTPException) as error:
                    if getattr(connections,'https',None):connections.https.close();connections.https=None
                    # URLや応答本文は出さず、再試行した理由と対象を残す。
                    reason = type(error).__name__
                    if str(error).startswith('Temporary published site HTTP '):
                        reason = str(error)
                    print(f"Published dependency attempt {attempt+1}/5: {entry['path']} ({reason})",
                          file=sys.stderr, flush=True)
                    if attempt==4:raise RuntimeError('Published dependency unavailable: '+entry['path']) from error
                    time.sleep(min(20.0, 1.5*(2**attempt)) + random.uniform(0.3, 1.8))
        if len(data)!=entry['bytes'] or hashlib.sha256(data).hexdigest()!=entry['sha256']:
            raise ValueError('Published dependency changed: '+entry['path'])
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(data)


def selected_entries(entries,area):
    return [entry for entry in entries if area=='all' or entry['path'].startswith('pikalab/')]


def matching_server_fixture(target, expected):
    try:
        current = target.read_bytes()
    except FileNotFoundError:
        return False
    if current.replace(b'\r\n', b'\n') != expected:
        raise ValueError(f"Refusing to overwrite existing server configuration: {target.name}. Use a clean CI checkout.")
    return True


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',type=Path,default=Path('.'))
    parser.add_argument('--reuse-root',type=Path,help='同じCIジョブで準備済みのcheckout。各素材を対象manifestのサイズとSHA-256で再照合する')
    parser.add_argument('--area',choices=('all','pikalab'),default='all',help='単独PikaLab検証は無関係なRoot素材を取得しない。Rootとの統合検証はallを使用する')
    options=parser.parse_args()
    root=options.root.resolve()
    reuse_root=options.reuse_root.resolve() if options.reuse_root else None
    spec=json.loads((root/'qa/published-dependencies.json').read_text(encoding='utf8'))
    entries=selected_entries(spec['files'],options.area)
    fixtures = []
    for fixture in selected_entries(spec.get('server_fixtures', []), options.area):
        target = safe_target(root, fixture['path'])
        expected = ('# CI fixture only. Never deploy this file.\n' + fixture['content']).encode('utf-8')
        matching_server_fixture(target, expected)
        fixtures.append((fixture['path'], expected))
    if reuse_root is None and os.environ.get('CI') == 'true':
        time.sleep(random.uniform(0.0, 6.0))
    with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(lambda entry:materialize(root,entry,reuse_root),entries))
    # Test fixtures contain only already-public response headers; actual Apache
    # routing, directory/auth rules and PHP configuration remain private.
    for name, expected in fixtures:
        target = safe_target(root, name)
        target.parent.mkdir(parents=True,exist_ok=True)
        try:
            with target.open('xb') as output:
                output.write(expected)
        except FileExistsError:
            if not matching_server_fixture(target, expected):
                raise
    print(f"Prepared {len(entries)} CI dependencies (area={options.area}); {sum(bool(x.get('ci_fixture')) for x in entries)} explicitly synthetic decorative fixtures. Private release overlay required.")


if __name__=='__main__':main()
