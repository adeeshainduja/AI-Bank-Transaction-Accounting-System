class AppException(Exception):
    def __init__(self, message: str, status_code: int = 400, details: any = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.details = details


class EntityNotFoundException(AppException):
    def __init__(self, entity_name: str, identifier: any):
        super().__init__(
            message=f"{entity_name} with ID '{identifier}' not found",
            status_code=404,
            details={"entity": entity_name, "id": identifier},
        )


class DuplicateResourceException(AppException):
    def __init__(self, message: str, details: any = None):
        super().__init__(message=message, status_code=409, details=details)


class CrossCompanyViolationException(AppException):
    def __init__(self, message: str = "Cross-company resource relationship is not permitted"):
        super().__init__(message=message, status_code=400)


class ValidationException(AppException):
    def __init__(self, message: str, details: any = None):
        super().__init__(message=message, status_code=422, details=details)
