from flask import Flask, send_from_directory
import os
BASE = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__)
@app.route('/')
def index():
    return send_from_directory(BASE, 'index.html')
if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5000, debug=True)
