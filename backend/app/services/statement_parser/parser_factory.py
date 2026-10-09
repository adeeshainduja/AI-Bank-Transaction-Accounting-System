from typing import Optional
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser
from app.services.statement_parser.csv_parser import CsvStatementParser
from app.services.statement_parser.excel_parser import ExcelStatementParser
from app.services.statement_parser.image_parser import ImageStatementParser
from app.services.statement_parser.json_parser import JsonStatementParser
from app.services.statement_parser.parser_router import StatementParserRouter
from app.services.statement_parser.pdf_parser import PdfStatementParser
from app.services.statement_parser.txt_parser import TxtStatementParser


class ParserFactory:
    """
    Factory creating statement parsers based on file extension or detected file content.
    """

    @staticmethod
    def get_parser(file_extension: str) -> BaseStatementParser:
        ext = file_extension.lower().lstrip(".")
        if ext == "csv":
            return CsvStatementParser()
        elif ext == "txt":
            return TxtStatementParser()
        elif ext in ("xlsx", "xls"):
            return ExcelStatementParser()
        elif ext == "pdf":
            return PdfStatementParser()
        elif ext == "json":
            return JsonStatementParser()
        elif ext in ("jpg", "jpeg", "png"):
            return ImageStatementParser()
        else:
            raise AppException(f"Unsupported statement file format: .{ext}")

    @staticmethod
    def get_parser_for_file(file_path: str, filename: Optional[str] = None) -> BaseStatementParser:
        return StatementParserRouter.get_parser_for_file(file_path, filename)
