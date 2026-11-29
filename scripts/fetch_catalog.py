"""Acquire a small attributed book-metadata snapshot from Open Library."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import Request,urlopen

ROOT=Path(__file__).resolve().parents[1]
BOOKS=[
 ('pride-prejudice','Pride and Prejudice','Jane Austen',1800,4,'Classic','sage'),
 ('frankenstein','Frankenstein','Mary Shelley',2200,1,'Gothic','red'),
 ('moby-dick','Moby Dick','Herman Melville',2400,3,'Adventure','blue'),
 ('alice-wonderland',"Alice's Adventures in Wonderland",'Lewis Carroll',1600,5,'Fantasy','yellow'),
 ('dorian-gray','The Picture of Dorian Gray','Oscar Wilde',1900,2,'Gothic','purple'),
 ('little-women','Little Women','Louisa May Alcott',2100,4,'Classic','pink'),
 ('great-expectations','Great Expectations','Charles Dickens',2300,3,'Classic','orange'),
 ('sherlock-holmes','The Adventures of Sherlock Holmes','Arthur Conan Doyle',2000,6,'Mystery','teal'),
]

def main():
    corrections=json.loads((ROOT/'data/metadata-corrections.json').read_text(encoding='utf-8'))
    products=[];sources=[];observed=datetime.now(timezone.utc).isoformat()
    for i,(slug,title,author,price,stock,category,color) in enumerate(BOOKS):
        if i:time.sleep(1.1)
        url='https://openlibrary.org/search.json?'+urlencode({'title':title,'author':author,'fields':'key,title,author_name,first_publish_year','limit':1})
        request=Request(url,headers={'User-Agent':'StorefrontReservationPortfolio/1.0 (educational metadata snapshot)'})
        with urlopen(request,timeout=30) as response:raw=response.read()
        records=json.loads(raw)['docs']
        if len(records)!=1:raise ValueError(f'Expected one reviewed result for {title}')
        fact=records[0]
        if not fact.get('author_name') or not fact.get('first_publish_year'):raise ValueError('Incomplete catalog metadata')
        key=fact['key']
        if not key.startswith('/works/'):key='/works/'+key
        products.append({'id':slug,'title':fact['title'],'author':', '.join(fact['author_name']),
                         'first_publish_year':fact['first_publish_year'],'source_url':'https://openlibrary.org'+key,
                         'price_cents':price,'stock':stock,'currency':'CAD','category':category,'color':color,
                         'data_note':'Book metadata is observed; price, stock, category and cover design are demo fixtures.'})
        if slug in corrections:
            correction=corrections[slug]
            if fact['first_publish_year'] not in {correction['observed_open_library_value'],correction['reviewed_value']}:
                raise ValueError('Reviewed publication-year correction needs another review')
            products[-1]['source_first_publish_year']=fact['first_publish_year']
            products[-1]['first_publish_year']=correction['reviewed_value']
            products[-1]['open_library_source_url']=products[-1]['source_url']
            products[-1]['source_url']=correction['reviewed_source_url']
            products[-1]['metadata_correction']=correction['reason']
        sources.append({'product_id':slug,'request_url':url,'response_sha256':hashlib.sha256(raw).hexdigest(),'observed_metadata':fact})
    (ROOT/'data').mkdir(exist_ok=True)
    (ROOT/'data/catalog.json').write_text(json.dumps(products,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    manifest={'retrieved_at_utc':observed,'provider':'Open Library / Internet Archive','method':'Eight public Search API requests, at least 1.1 seconds apart',
              'documentation_url':'https://openlibrary.org/dev/docs/api/search','sources':sources,
              'not_observed':['retail prices','retail stock','sales','book-cover artwork'],
              'disclosure':'No retailer data, payment activity or employer data is used.'}
    (ROOT/'data/source-manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    print(json.dumps({'products':len(products),'titles':[p['title'] for p in products]}))

if __name__=='__main__':main()
