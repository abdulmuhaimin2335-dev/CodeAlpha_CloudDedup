"""Compare private AWS console exports locally. Never import or extract downloaded code."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
PROTECTED = {
    ("get", "/activity"), ("get", "/stats"), ("get", "/records"),
    ("get", "/reviews"), ("post", "/reviews"), ("post", "/records"), ("post", "/bulk")
}


def require(condition, reason):
    if not condition:
        raise SystemExit("FAIL  " + reason)


def verify(package, spec):
    source = (ROOT / "backend/lambda_function.py").read_bytes()
    with ZipFile(package) as archive:
        files = [f for f in archive.infolist() if not f.is_dir()]
        require(len(files) == 1 and files[0].filename == "lambda_function.py", "Unexpected package layout")
        require(files[0].file_size == len(source) and archive.read(files[0]) == source, "Lambda code differs")
    print("PASS  Lambda SHA-256", hashlib.sha256(source).hexdigest())

    api = json.loads(Path(spec).read_bytes())
    config = (ROOT / "frontend/src/config.js").read_text(encoding="utf8")
    public = dict(re.findall(r'export const (\w+)\s*=\s*"([^"]+)"', config))
    auth = api["components"]["securitySchemes"]["CloudDedupAuth"]["x-amazon-apigateway-authorizer"]
    jwt = auth["jwtConfiguration"]
    require(auth["type"] == "jwt" and jwt["issuer"] == public["authority"]
            and jwt["audience"] == [public["clientId"]], "Issuer, audience or authorizer type differs")
    routes = {(method, path): operation for path, entry in api["paths"].items()
              for method, operation in entry.items()
              if method in {"get", "post", "put", "delete", "patch", "head", "x-amazon-apigateway-any-method"}}
    require(set(routes) == PROTECTED | {("get", "/health")}, "Unexpected API route set")
    for (method, path), operation in sorted(routes.items()):
        label = method.upper() + " " + path
        security = operation.get("security", api.get("security", []))
        expected = [{"CloudDedupAuth": ["openid"]}] if (method, path) in PROTECTED else []
        require(security == expected, "Unexpected authorization on " + label)
        integration = operation["x-amazon-apigateway-integration"]
        require(integration["uri"].endswith(":function:CloudDedupBackend/invocations")
                and integration["type"] == "aws_proxy", "Unexpected Lambda integration on " + label)
        print("PASS ", label, "JWT + openid" if expected else "public")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", help="Lambda function code ZIP")
    parser.add_argument("spec", help="Deployed stage OpenAPI JSON with API Gateway extensions")
    args = parser.parse_args()
    verify(args.package, args.spec)
